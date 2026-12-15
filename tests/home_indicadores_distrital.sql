-- Ejecutar después de 0142 dentro de una transacción que se revierte al finalizar.
create temporary table hd_test (distrital uuid, a uuid, b uuid, c uuid, autor uuid, inactivo uuid, c2 uuid, baseline jsonb);
grant select, update on hd_test to authenticated;

do $$
declare
  ids uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  u uuid;
begin
  if has_function_privilege('anon', 'public.home_indicadores_distrital()', 'EXECUTE') then
    raise exception 'La función está expuesta a usuarios anónimos';
  end if;
  insert into public.feriados(fecha, nombre, tipo)
  select d::date, 'Feriado indicador distrital', 'feriado'
  from generate_series((now() at time zone 'America/Argentina/Buenos_Aires')::date - 29,
                       (now() at time zone 'America/Argentina/Buenos_Aires')::date, interval '1 day') d
  where extract(isodow from d) < 6 and not exists (select 1 from public.feriados f where f.fecha = d::date)
  order by d limit 1;
  foreach u in array ids loop
    perform public._crear_auth(u, u::text || '@example.invalid', 'clave-uno-1234');
    insert into public.profiles(id, login, name, role)
    values (u, 'hd-' || u::text, 'Prueba indicador', case when u = ids[1] then 'distrital' else 'areal' end);
  end loop;
  insert into hd_test values (ids[1], ids[2], ids[3], ids[4], ids[5], ids[6], ids[7], null);
end $$;

set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claim.sub', (select distrital::text from hd_test), true);
  update hd_test set baseline = public.home_indicadores_distrital() where distrital is not null;
  perform set_config('request.jwt.claim.sub', (select a::text from hd_test), true);
  begin
    perform public.home_indicadores_distrital();
    raise exception 'Un usuario areal accedió a los indicadores distritales';
  exception when others then
    if sqlerrm <> 'Sin permiso' then raise; end if;
  end;
end $$;
reset role;

do $$
declare
  ids hd_test%rowtype;
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  habil date;
  dias date[];
  tipo_agenda bigint;
  lugar bigint; tipo bigint; dimension bigint; evento bigint;
  labor bigint;
  pendiente bigint; rechazada bigint;
  feriado date; escuela bigint;
begin
  select * into ids from hd_test;
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.inspectores(user_id, nombre, cuil, activo) values
    (ids.a, 'Baja en ambas', ids.a::text, true),
    (ids.b, 'Alta en labores', ids.b::text, true),
    (ids.c, 'Alta en agenda', ids.c::text, true),
    (ids.c2, 'Alta en agenda 2', ids.c2::text, true),
    (ids.inactivo, 'Inactivo', ids.inactivo::text, false);
  select array_agg(d::date order by d) into dias
  from generate_series(hoy - 29, hoy, interval '1 day') d
  where extract(isodow from d) < 6 and not exists (select 1 from public.feriados f where f.fecha = d::date);
  if coalesce(cardinality(dias), 0) < 2 then raise exception 'Se requieren al menos dos días hábiles para la prueba'; end if;
  select id into tipo_agenda from public.evento_tipos where nombre = 'Agenda Anticipada' and rol = 'areal';
  select min(id) filter (where coleccion = 'labor_lugar'), min(id) filter (where coleccion = 'labor_tipo'),
         min(id) filter (where coleccion = 'labor_dimension'), min(id) filter (where coleccion = 'labor_evento')
    into lugar, tipo, dimension, evento from public.catalogos;

  -- B supera el umbral gracias a sus participaciones en equipo; C lo alcanza en agenda.
  foreach habil in array dias[1:ceil(cardinality(dias) / 2.0)::int] loop
    insert into public.labores(user_id, autor, fecha, lugar_id, tipo_id, dimension_id, evento_id, motivo, estado)
    values (ids.autor, 'Autor', habil, lugar, tipo, dimension, evento, 'Prueba', 'Vista por JD3') returning id into labor;
    insert into public.labor_inspectores(labor_id, user_id, nombre) values (labor, ids.b, 'Participante');
    insert into public.eventos(fecha, tipo_id, nombre, user_id, rol, autor)
    values (habil, tipo_agenda, 'Prueba agenda', ids.c, 'areal', 'Inspector'),
           (habil, tipo_agenda, 'Prueba agenda', ids.c2, 'areal', 'Inspector');
  end loop;
  select fecha into feriado from public.feriados where nombre = 'Feriado indicador distrital';
  insert into public.labores(user_id, autor, fecha, lugar_id, tipo_id, dimension_id, evento_id, motivo, estado)
  values (ids.a, 'Inspector', feriado, lugar, tipo, dimension, evento, 'Prueba feriado', 'Vista por JD3');
  insert into public.eventos(fecha, tipo_id, nombre, user_id, rol, autor)
  values (feriado, tipo_agenda, 'Prueba feriado', ids.a, 'areal', 'Inspector');
  -- Las fechas anteriores al período cuentan como pendientes, pero no para el porcentaje.
  insert into public.labores(user_id, autor, fecha, lugar_id, tipo_id, dimension_id, evento_id, motivo, estado)
  values (ids.a, 'Inspector', hoy - 30, lugar, tipo, dimension, evento, 'Prueba anterior', 'Pendiente');
  select id into pendiente from public.salida_estados where nombre = 'Pendiente';
  select id into rechazada from public.salida_estados where nombre = 'Rechazada';
  insert into public.salidas(user_id, cue, clave, escuela, titulo, fecha, destino, estado_id, enviar_mail)
  values (ids.a, 'prueba', 'prueba', 'Prueba', 'Salida prueba', hoy, 'Museo', pendiente, false),
         (ids.a, 'prueba', 'prueba', 'Prueba', 'Salida rechazada', hoy, 'Museo', rechazada, false);
  insert into public.escuelas(cue, clave, nombre) values ('hd-' || ids.a::text, 'hd-' || ids.a::text, 'Escuela prueba')
  returning id into escuela;
  insert into public.disposiciones(inspector, email_jefatura, docente_nombre, docente_cuil, docente_email,
    escuela_cubrir_id, escuela_cubrir_clave, escuela_cubrir_nombre, cargo_cubrir, revista_cubrir, tipo, motivo,
    fecha_designacion, numero_designacion, escuela_base_id, escuela_base_clave, escuela_base_nombre, cargo_base,
    revista_base, fecha_desde, usuario, estado)
  select 'Inspector', 'jefatura@abc.gob.ar', 'Docente', '20123456789', 'docente@abc.gob.ar',
    escuela, 'prueba', 'Prueba', 'Director', 'Titular', 'Asignación AP', 'Acto Público',
    hoy, '123', escuela, 'prueba', 'Prueba', 'Docente', 'Titular', hoy, 'Prueba', estado
  from unnest(array['Pendiente', 'En proceso', 'Rechazada']) estado;
end $$;

set local role authenticated;
do $$
declare r jsonb; base jsonb; areal jsonb;
begin
  perform set_config('request.jwt.claim.sub', (select distrital::text from hd_test), true);
  r := public.home_indicadores_distrital();
  select baseline into base from hd_test;
  if (r->>'inspectores_baja_carga')::int <> (base->>'inspectores_baja_carga')::int + 1 then
    raise exception 'No se aplicó el umbral a ambas cargas: antes %, después %', base, r;
  end if;
  if (r->>'inspectores_baja_labores')::int is distinct from (base->>'inspectores_baja_labores')::int + 3
     or base->>'inspectores_baja_labores' is null then
    raise exception 'Conteo independiente de baja carga de labores incorrecto: antes %, después %', base, r;
  end if;
  if (r->>'inspectores_baja_agenda')::int is distinct from (base->>'inspectores_baja_agenda')::int + 2
     or base->>'inspectores_baja_agenda' is null then
    raise exception 'Conteo independiente de baja carga de agenda incorrecto: antes %, después %', base, r;
  end if;
  if (r->>'labores_pendientes')::int <> (base->>'labores_pendientes')::int + 1 then raise exception 'Conteo de labores incorrecto'; end if;
  if (r->>'salidas_pendientes')::int <> (base->>'salidas_pendientes')::int + 1 then raise exception 'Conteo de salidas incorrecto'; end if;
  if (r->>'disposiciones_pendientes')::int <> (base->>'disposiciones_pendientes')::int + 2 then raise exception 'Conteo de disposiciones incorrecto'; end if;
  perform set_config('request.jwt.claim.sub', (select b::text from hd_test), true);
  areal := public.home_indicadores_areal();
  if (areal->>'habiles')::int <> (r->>'habiles')::int or round((areal->>'labores')::numeric * 100 / (areal->>'habiles')::numeric) < 50
     or (areal->>'agenda')::int <> 0 then raise exception 'El cálculo de labores no coincide con el home areal: %', areal; end if;
  perform set_config('request.jwt.claim.sub', (select c::text from hd_test), true);
  areal := public.home_indicadores_areal();
  if round((areal->>'agenda')::numeric * 100 / (areal->>'habiles')::numeric) < 50
     or (areal->>'labores')::int <> 0 then raise exception 'El cálculo de agenda no coincide con el home areal: %', areal; end if;
end $$;
reset role;
select 'ok home_indicadores_distrital';
