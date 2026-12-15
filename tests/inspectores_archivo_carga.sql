-- Ejecutar después de 0143 dentro de una transacción que se revierte al finalizar.
create temporary table ic_test (distrital uuid, areal uuid, inactivo uuid, inspector bigint, otro bigint, sin_usuario bigint);
grant select on ic_test to authenticated;

do $$
declare
  d uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  i bigint; j bigint; k bigint; l bigint; tipo_agenda bigint;
  lugar bigint; tipo bigint; dimension bigint; evento bigint;
begin
  if has_function_privilege('anon', 'public.inspector_archivar(bigint, boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'public.inspectores_carga(date, date)', 'EXECUTE') then
    raise exception 'Funciones expuestas a anónimos';
  end if;
  perform public._crear_auth(d, d::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(a, a::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(b, b::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, active) values
    (d, 'ic-' || d::text, 'Distrito', 'distrital', true),
    (a, 'ic-' || a::text, 'Inspector activo', 'areal', true),
    (b, 'ic-' || b::text, 'Inspector inactivo', 'areal', false);
  insert into public.inspectores(user_id, nombre, cuil, activo) values (a, 'Inspector activo', a::text, true) returning id into i;
  insert into public.inspectores(user_id, nombre, cuil, activo) values (b, 'Inspector inactivo', b::text, false) returning id into j;
  insert into public.inspectores(nombre, cuil, activo) values ('Sin usuario', gen_random_uuid()::text, false) returning id into k;
  insert into ic_test values (d, a, b, i, j, k);
  delete from public.feriados where fecha between '2024-01-08' and '2024-01-14';
  insert into public.feriados(fecha, nombre, tipo) values ('2024-01-09', 'Prueba', 'feriado');
  select id into tipo_agenda from public.evento_tipos where nombre = 'Agenda Anticipada' and rol = 'areal';
  select min(id) filter (where coleccion = 'labor_lugar'), min(id) filter (where coleccion = 'labor_tipo'),
         min(id) filter (where coleccion = 'labor_dimension'), min(id) filter (where coleccion = 'labor_evento')
  into lugar, tipo, dimension, evento from public.catalogos;
  insert into public.labores(user_id, autor, fecha, lugar_id, tipo_id, dimension_id, evento_id, motivo)
  values (a, 'Inspector', '2024-01-08', lugar, tipo, dimension, evento, 'Primera') returning id into l;
  insert into public.labor_inspectores(labor_id, user_id, nombre) values (l, a, 'Autor'), (l, b, 'Participante');
  insert into public.labores(user_id, autor, fecha, lugar_id, tipo_id, dimension_id, evento_id, motivo)
  values (a, 'Inspector', '2024-01-08', lugar, tipo, dimension, evento, 'Segunda'),
         (a, 'Inspector', '2024-01-09', lugar, tipo, dimension, evento, 'Feriado'),
         (a, 'Inspector', '2024-01-15', lugar, tipo, dimension, evento, 'Fuera del período');
  insert into public.eventos(fecha, tipo_id, nombre, user_id, rol, autor) values
    ('2024-01-08', tipo_agenda, 'Primero', a, 'areal', 'Inspector'),
    ('2024-01-08', tipo_agenda, 'Segundo', a, 'areal', 'Inspector'),
    ('2024-01-09', tipo_agenda, 'Feriado', a, 'areal', 'Inspector'),
    ('2024-01-13', tipo_agenda, 'Sábado', a, 'areal', 'Inspector');
end $$;

set local role authenticated;
do $$
declare t ic_test%rowtype; r jsonb; f jsonb; rechazado boolean;
begin
  select * into t from ic_test;
  perform set_config('request.jwt.claim.sub', t.areal::text, true);
  begin perform public.inspector_archivar(t.otro, true); raise exception 'Areal archivó un inspector';
  exception when others then if sqlerrm <> 'Sin permiso' then raise; end if; end;
  begin perform public.inspectores_carga('2024-01-08', '2024-01-14'); raise exception 'Areal consultó la carga';
  exception when others then if sqlerrm <> 'Sin permiso' then raise; end if; end;

  perform set_config('request.jwt.claim.sub', t.distrital::text, true);
  begin perform public.inspector_archivar(t.inspector, true); raise exception 'Se archivó un inspector activo';
  exception when others then if sqlerrm <> 'Solo se pueden archivar inspectores inactivos' then raise; end if; end;
  begin perform public.inspectores_carga('2024-01-14', '2024-01-08'); raise exception 'Se aceptó un rango invertido';
  exception when others then if sqlerrm <> 'Rango de fechas inválido' then raise; end if; end;
  r := public.inspectores_carga('2024-01-08', '2024-01-14');
  if (r->>'habiles')::int <> 4 then raise exception 'Días hábiles incorrectos: %', r->>'habiles'; end if;
  select x into f from jsonb_array_elements(r->'filas') x where (x->>'id')::bigint = t.inspector;
  if (f->>'labores')::int is distinct from 3 or (f->>'labores_dias')::int is distinct from 1
    or (f->>'agenda')::int is distinct from 4 or (f->>'agenda_dias')::int is distinct from 1 then
    raise exception 'Conteos o días incorrectos: %', f;
  end if;
  select x into f from jsonb_array_elements(r->'filas') x where (x->>'id')::bigint = t.otro;
  if (f->>'labores')::int is distinct from 1 or (f->>'labores_dias')::int is distinct from 1 then
    raise exception 'No se contó la labor de equipo: %', f;
  end if;
  if not exists (select 1 from jsonb_array_elements(r->'filas') x where (x->>'id')::bigint = t.sin_usuario and x->>'user_id' is null) then
    raise exception 'No figura el inspector sin usuario';
  end if;
  perform public.inspector_archivar(t.otro, true);
  r := public.inspectores_carga('2024-01-08', '2024-01-14');
  if exists (select 1 from jsonb_array_elements(r->'filas') x where (x->>'id')::bigint = t.otro) then raise exception 'El archivado aparece en la carga'; end if;
  rechazado := false;
  begin perform public.inspector_activo(t.otro, true);
  exception when check_violation then rechazado := true; end;
  if not rechazado then raise exception 'Se activó un inspector archivado'; end if;
  perform public.inspector_archivar(t.otro, false);
  if not exists (select 1 from public.inspectores where id = t.otro and not activo and not archivado) then
    raise exception 'Restaurar debe mantener el inspector inactivo';
  end if;
  r := public.inspectores_carga('2024-01-13', '2024-01-14');
  if (r->>'habiles')::int <> 0 then raise exception 'El fin de semana debe tener cero días hábiles'; end if;
end $$;
reset role;
select 'ok inspectores_archivo_carga';
