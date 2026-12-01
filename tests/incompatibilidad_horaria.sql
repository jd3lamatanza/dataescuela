-- Ejecutar después de 0114 dentro de una transacción que se revierte al finalizar.
create temporary table incompatibilidad_test (cuil text, escolar uuid, eoe uuid, distrito uuid, inspector uuid, escuela_a bigint, escuela_b bigint);
grant select on incompatibilidad_test to authenticated;

do $$
declare
  c text := '20123456789';
  cue_a text := 'ia' || substr(gen_random_uuid()::text, 1, 8);
  cue_b text := 'ib' || substr(gen_random_uuid()::text, 1, 8);
  clave_a text := 'IA' || substr(gen_random_uuid()::text, 1, 6);
  clave_b text := 'IB' || substr(gen_random_uuid()::text, 1, 6);
  esc uuid := gen_random_uuid(); ori uuid := gen_random_uuid(); dis uuid := gen_random_uuid(); ins uuid := gen_random_uuid();
  ea bigint := -9223372036854775321; eb bigint := -9223372036854775322;
  cargo_directivo bigint; cargo_eoe bigint;
begin
  insert into public.escuelas(id, cue, clave, nombre) values
    (ea, cue_a, clave_a, 'Escuela A'), (eb, cue_b, clave_b, 'Escuela B');
  insert into public.catalogos(coleccion, nombre) values ('cargo_directivo', 'Director Test')
    on conflict (coleccion, nombre) do update set activo = true returning id into cargo_directivo;
  insert into public.catalogos(coleccion, nombre) values ('cargo_eoe', 'Orientador Test')
    on conflict (coleccion, nombre) do update set activo = true returning id into cargo_eoe;
  insert into public.equipo_directivo(escuela_id, cargo_id, apellido_nombre, cuil, activo)
    values (ea, cargo_directivo, 'Integrante Test', c, true);
  insert into public.equipo_orientacion(escuela_id, cargo_id, apellido_nombre, cuil, activo)
    values (eb, cargo_eoe, 'Integrante Test EOE', c, true);

  perform public._crear_auth(esc, esc::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (esc, 'ia-' || esc::text, 'Cuenta escolar A', 'escolar', cue_a);
  perform public._crear_auth(ori, ori::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (ori, 'ib-' || ori::text, 'Cuenta EOE B', 'eoe', cue_b);
  perform public._crear_auth(dis, dis::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (dis, 'id-' || dis::text, 'Jefatura', 'distrital');
  perform public._crear_auth(ins, ins::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (ins, 'ii-' || ins::text, 'Inspector', 'areal');
  insert into public.inspectores(user_id, nombre, cuil, escuelas_asignadas) values (ins, 'Inspector', '99123456789', array[clave_a]);
  insert into incompatibilidad_test values (c, esc, ori, dis, ins, ea, eb);
end $$;

do $$
declare t record;
begin
  select * into t from incompatibilidad_test;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.declaracion_incompatibilidad_registrar(t.cuil, 'file-id-test-0001', 1234, t.escolar);
end $$;

set local role authenticated;
do $$
declare t record; anterior text; bloqueado boolean; filas integer;
begin
  select * into t from incompatibilidad_test;
  if has_table_privilege('authenticated', 'public.declaraciones_incompatibilidad', 'select') then
    raise exception 'La tabla no debe estar expuesta';
  end if;
  if has_function_privilege('authenticated', 'public.declaracion_incompatibilidad_registrar(text,text,bigint,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.declaracion_incompatibilidad_eliminar(text,uuid)', 'execute') then
    raise exception 'La mutación debe quedar detrás del servicio de Drive';
  end if;

  perform set_config('request.jwt.claim.sub', t.escolar::text, true);
  if (select count(*) from public.declaracion_incompatibilidad_mias() where cuil = t.cuil) <> 1 then
    raise exception 'El rol escolar debe listar su equipo directivo';
  end if;
  if not (select puede_eliminar from public.declaracion_incompatibilidad_mias() where cuil = t.cuil) then
    raise exception 'La cuenta que carga puede eliminar';
  end if;

  perform set_config('request.jwt.claim.sub', t.distrito::text, true);
  if (select count(*) from public.declaraciones_incompatibilidad_escuela(t.escuela_a) where cuil = t.cuil) <> 1
    or (select count(*) from public.declaraciones_incompatibilidad_escuela(t.escuela_b) where cuil = t.cuil) <> 1 then
    raise exception 'La declaración debe aparecer en todas las escuelas con ese CUIL';
  end if;
  if public.declaracion_incompatibilidad_archivo(t.cuil, t.escuela_b) <> 'file-id-test-0001' then
    raise exception 'Jefatura debe poder obtener el archivo de la ficha escolar';
  end if;

  perform set_config('request.jwt.claim.sub', t.inspector::text, true);
  if (select count(*) from public.declaraciones_incompatibilidad_escuela(t.escuela_a) where cuil = t.cuil) <> 1 then
    raise exception 'El inspector asignado debe ver el documento';
  end if;
  bloqueado := false;
  begin
    perform public.declaraciones_incompatibilidad_escuela(t.escuela_b);
  exception when raise_exception then
    if sqlerrm <> 'Sin permiso' then raise; end if;
    bloqueado := true;
  end;
  if not bloqueado then raise exception 'El inspector no debe ver escuelas no asignadas'; end if;

  perform set_config('request.jwt.claim.sub', t.eoe::text, true);
  if (select count(*) from public.declaracion_incompatibilidad_mias() where cuil = t.cuil and tiene_archivo) <> 1 then
    raise exception 'El mismo CUIL debe mostrar el archivo al equipo EOE de otra escuela';
  end if;
end $$;
reset role;
do $$
declare t record; anterior text; bloqueado boolean;
begin
  select * into t from incompatibilidad_test;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  bloqueado := false;
  begin
    perform public.declaracion_incompatibilidad_registrar(t.cuil, 'file-id-test-0002', 4321, t.eoe);
  exception when raise_exception then
    if sqlerrm not like '%puede reemplazarla%' then raise; end if;
    bloqueado := true;
  end;
  if not bloqueado then raise exception 'Otra cuenta no puede reemplazar el archivo'; end if;
  bloqueado := false;
  begin
    perform public.declaracion_incompatibilidad_eliminar(t.cuil, t.eoe);
  exception when raise_exception then
    if sqlerrm not like '%puede eliminarla%' then raise; end if;
    bloqueado := true;
  end;
  if not bloqueado then raise exception 'Solo la cuenta que subió puede borrar'; end if;

  anterior := public.declaracion_incompatibilidad_registrar(t.cuil, 'file-id-test-0002', 4321, t.escolar);
  if anterior <> 'file-id-test-0001' then raise exception 'El reemplazo debe devolver el anterior'; end if;
  if public.declaracion_incompatibilidad_eliminar(t.cuil, t.escolar) <> 'file-id-test-0002' then
    raise exception 'La cuenta autora debe poder eliminar';
  end if;
end $$;
select 'ok incompatibilidad_horaria';
