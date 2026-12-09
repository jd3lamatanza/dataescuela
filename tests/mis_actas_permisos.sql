-- Ejecutar después de 0125 dentro de una transacción que se revierte.
create temporary table actas_test (areal uuid, otro uuid, escolar uuid, distrital uuid);
grant select on actas_test to authenticated, service_role;
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); e uuid := gen_random_uuid(); d uuid := gen_random_uuid();
begin
  perform public._crear_auth(a, a::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(b, b::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(e, e::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(d, d::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, permiso_avanzado) values
    (a, a::text, 'Inspector prueba', 'areal', false),
    (b, b::text, 'Otro inspector', 'areal', false),
    (e, e::text, 'Escuela prueba', 'escolar', false),
    (d, d::text, 'Distrito prueba', 'distrital', true);
  insert into public.actas_areales(usuario_id, titulo, drive_file_id, updated_at) values
    (a, 'Acta uno', 'fichero-prueba-uno', '2026-04-03T12:00:00Z'),
    (a, 'Acta cero', 'fichero-prueba-cero', '2026-04-02T12:00:00Z'),
    (b, 'Acta dos', 'fichero-prueba-dos', '2026-04-01T12:00:00Z');
  insert into actas_test values (a, b, e, d);
end $$;
set local role authenticated;
do $$
declare t record; bloqueado boolean := false;
begin
  select * into t from actas_test;
  perform set_config('request.jwt.claim.sub', t.areal::text, true);
  if (select count(*) from public.actas_areales) <> 2 then raise exception 'Aislamiento de actas incorrecto'; end if;
  if (public.actas_listar('Acta', null, null, 'titulo', 1, 0)->>'total')::int <> 2
    or public.actas_listar('', null, null, 'titulo', 1, 0)->'filas'->0->>'titulo' <> 'Acta cero'
    or public.actas_listar('', null, null, 'titulo', 1, 1)->'filas'->0->>'titulo' <> 'Acta uno'
    or (public.actas_listar('', '2026-04-03', '2026-04-03', 'recientes', 15, 0)->>'total')::int <> 1
    or (public.actas_listar('%', null, null, 'recientes', 15, 0)->>'total')::int <> 0 then
    raise exception 'Búsqueda, filtros u orden del listado incorrectos';
  end if;
  insert into public.actas_plantillas(usuario_id, encabezado, cierre) values (t.areal, 'Encabezado', 'Cierre');
  begin insert into public.actas_plantillas(usuario_id, encabezado, cierre) values (t.otro, 'Ajeno', 'Ajeno');
  exception when insufficient_privilege then bloqueado := true; end;
  if not bloqueado then raise exception 'Se permitió modificar la plantilla ajena'; end if;
  perform set_config('request.jwt.claim.sub', t.escolar::text, true);
  if (select count(*) from public.actas_areales) <> 0 or (select count(*) from public.actas_plantillas) <> 0 then
    raise exception 'Escolar no debe acceder a las actas';
  end if;
  bloqueado := false;
  begin perform public.actas_listar(); exception when raise_exception then bloqueado := true; end;
  if not bloqueado then raise exception 'Escolar puede consultar el listado'; end if;
  perform set_config('request.jwt.claim.sub', t.distrital::text, true);
  insert into public.actas_configuracion(id, membrete) values (true, 'Membrete de prueba');
  perform public.simular_iniciar(t.otro);
  if (select count(*) from public.actas_areales) <> 1 or exists (select 1 from public.actas_plantillas) then
    raise exception 'El ingreso simulado no respeta al inspector';
  end if;
  if (select membrete from public.actas_configuracion where id) <> 'Membrete de prueba' then
    raise exception 'El inspector no puede leer el membrete';
  end if;
  perform public.simular_salir();
end $$;
reset role;
set local role service_role;
do $$
declare t record; a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); resultado jsonb;
begin
  select * into t from actas_test;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  resultado := public.actas_carpeta_reservar(t.areal, a);
  if resultado->>'estado' <> 'reservada' then raise exception 'No se reservó la carpeta'; end if;
  resultado := public.actas_carpeta_reservar(t.areal, b);
  if resultado->>'estado' <> 'ocupada' then raise exception 'La reserva concurrente no se bloqueó'; end if;
  if public.actas_carpeta_confirmar(t.areal, b, 'carpeta-prueba-uno') then raise exception 'Reserva ajena confirmada'; end if;
  if not public.actas_carpeta_confirmar(t.areal, a, 'carpeta-prueba-uno') then raise exception 'No se confirmó la carpeta'; end if;
  resultado := public.actas_carpeta_reservar(t.areal, b);
  if resultado->>'estado' <> 'lista' or resultado->>'id' <> 'carpeta-prueba-uno' then raise exception 'No se conservó la carpeta'; end if;
end $$;
reset role;
select 'ok mis_actas_permisos';
