-- Ejecutar después de 0123 dentro de una transacción revertida.
create temporary table st_tipos (escolar uuid, areal uuid, ajeno uuid, distrito uuid, escuela bigint, clave text, cue text, antigua bigint, barrio bigint, otra bigint);
grant select, update on st_tipos to authenticated;
do $$
declare
  esc uuid := gen_random_uuid(); inspector uuid := gen_random_uuid(); ajeno uuid := gen_random_uuid(); dis uuid := gen_random_uuid();
  clave text := 'test-' || gen_random_uuid()::text; cue text := 'test-' || gen_random_uuid()::text; escuela bigint; antigua bigint;
begin
  perform public._crear_auth(esc, esc::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(inspector, inspector::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(ajeno, ajeno::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(dis, dis::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values
    (esc, esc::text, 'Escuela prueba', 'escolar', cue),
    (inspector, inspector::text, 'Inspector prueba', 'areal', null),
    (ajeno, ajeno::text, 'Inspector ajeno', 'areal', null),
    (dis, dis::text, 'Distrito prueba', 'distrital', null);
  insert into public.escuelas(cue, clave, tipo, numero, nombre) values (cue, clave, 'EP', 999, 'Prueba') returning id into escuela;
  insert into public.inspectores(user_id, cuil, nombre, escuelas_asignadas) values
    (inspector, inspector::text, 'Inspector prueba', array[clave]),
    (ajeno, ajeno::text, 'Inspector ajeno', array['otra']);
  insert into public.salidas(user_id, cue, clave, escuela, titulo, fecha, destino, estado_id)
    values (esc, cue, clave, 'Escuela prueba', 'Salida antigua', current_date, 'Museo', public._salida_estado_id('Pendiente')) returning id into antigua;
  insert into st_tipos values (esc, inspector, ajeno, dis, escuela, clave, cue, antigua, null, null);
end $$;
set local role authenticated;
do $$
declare t record; barrio bigint; otra bigint; id1 bigint; id2 bigint; fallo boolean := false;
begin
  select * into t from st_tipos;
  select id into barrio from public.salida_tipos where nombre = 'Dentro del Barrio';
  select id into otra from public.salida_tipos where nombre = 'Fuera del País';
  if (select count(*) from public.salida_tipos) <> 5 then raise exception 'Faltan tipos de salida'; end if;
  perform set_config('request.jwt.claim.sub', t.escolar::text, true);
  if not exists (select 1 from public.salidas where id = t.antigua and tipo_id is null and id_hex = upper(to_hex(id))) then
    raise exception 'La salida antigua debe permanecer sin tipo y tener ID hexadecimal';
  end if;
  id1 := public.salida_crear_tipificada('Salida barrio', current_date, 'Plaza', null, barrio);
  id2 := public.salida_crear_tipificada('Salida fuera', current_date, 'Museo', null, otra);
  update st_tipos set barrio = id1, otra = id2;
  begin perform public.salida_crear_tipificada('Inválida', current_date, 'Museo', null, -1);
    exception when raise_exception then fallo := true; end;
  if not fallo then raise exception 'Tipo inválido aceptado'; end if;
  perform public.salida_tipo_guardar(t.antigua, otra);
  if not exists (select 1 from public.salidas where id = t.antigua and tipo_id = otra) then raise exception 'No se guardó tipo en salida antigua'; end if;
  perform set_config('request.jwt.claim.sub', t.ajeno::text, true);
  fallo := false;
  begin perform public.salida_visar(id1); exception when raise_exception then fallo := true; end;
  if not fallo then raise exception 'Inspector ajeno pudo visar'; end if;
  perform set_config('request.jwt.claim.sub', t.areal::text, true);
  perform public.salida_visar(id1);
  perform public.salida_visar(id2);
  if not exists (select 1 from public.salidas where id = id1 and visado_at is not null
      and estado_id = public._salida_estado_id('Aprobada') and evento_id is not null) then
    raise exception 'Visar barrio debe aprobar y crear evento';
  end if;
  if not exists (select 1 from public.salida_mensajes where salida_id = id1 and texto like 'Aprobada automáticamente%') then
    raise exception 'Falta constancia en seguimiento';
  end if;
  if not exists (select 1 from public.salidas where id = id2 and visado_at is not null
      and estado_id = public._salida_estado_id('Pendiente') and evento_id is null) then
    raise exception 'El otro tipo no debe aprobarse al visar';
  end if;
  perform set_config('request.jwt.claim.sub', t.escolar::text, true);
  fallo := false;
  begin perform public.salida_tipo_guardar(id2, barrio); exception when raise_exception then fallo := true; end;
  if not fallo then raise exception 'No se puede cambiar el tipo tras visar'; end if;
  perform set_config('request.jwt.claim.sub', t.distrito::text, true);
  id1 := public.salida_crear_distrital_tipificada(t.escuela, 'Salida distrital', current_date, 'Museo', null, otra);
  if not exists (select 1 from public.salidas where id = id1 and tipo_id = otra and creada_por_distrital) then
    raise exception 'No se guardó tipo en salida distrital';
  end if;
end $$;
reset role;
select 'ok salidas_tipos';
