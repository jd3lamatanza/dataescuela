-- Ejecutar con 0126 en una transacción revertida.
create temporary table supervision_actas_test (a uuid, b uuid, d uuid, escolar uuid, token text);
grant select on supervision_actas_test to authenticated;
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); d uuid := gen_random_uuid(); e uuid := gen_random_uuid(); token text := gen_random_uuid()::text;
begin
  perform public._crear_auth(a, a::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(b, b::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(d, d::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(e, e::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, permiso_avanzado, active) values
    (a, a::text, 'Inspector A ' || token, 'areal', false, true),
    (b, b::text, 'Inspector B ' || token, 'areal', false, false),
    (d, d::text, 'Distrito ' || token, 'distrital', true, true),
    (e, e::text, 'Escuela ' || token, 'escolar', false, true);
  insert into public.actas_areales(usuario_id, titulo, drive_file_id, updated_at, eliminando) values
    (a, token || ' Alfa', 'test-uno-' || token, '2026-04-03T12:00:00Z', false),
    (a, token || ' Beta', 'test-dos-' || token, '2026-04-02T12:00:00Z', false),
    (b, token || ' Gamma', 'test-tres-' || token, '2026-04-01T12:00:00Z', false),
    (b, token || ' Pendiente', 'test-cuatro-' || token, '2026-04-01T12:00:00Z', true);
  insert into supervision_actas_test values (a, b, d, e, token);
end $$;
set local role authenticated;
do $$
declare t record; r jsonb; rechazado boolean;
begin
  select * into t from supervision_actas_test;
  perform set_config('request.jwt.claim.sub', t.d::text, true);
  if exists (select 1 from public.actas_areales where usuario_id in (t.a, t.b)) then raise exception 'La tabla no debe abrirse directamente al distrital'; end if;
  if (select count(*) from public.actas_supervision_inspectores() i where i.id in (t.a, t.b)) <> 2 then raise exception 'Falta el inspector activo o el inactivo con actas'; end if;
  r := public.actas_supervision_listar(null, t.token, null, null, 'titulo', 1, 0);
  if (r->>'total')::int <> 3 or r->'filas'->0->>'titulo' <> t.token || ' Alfa' then raise exception 'Listado, total u orden incorrectos'; end if;
  r := public.actas_supervision_listar(null, t.token, null, null, 'titulo', 1, 1);
  if r->'filas'->0->>'titulo' <> t.token || ' Beta' then raise exception 'Paginación incorrecta'; end if;
  r := public.actas_supervision_listar(t.b, t.token, null, null, 'recientes', 15, 0);
  if (r->>'total')::int <> 1 or r->'filas'->0->>'usuario_id' <> t.b::text then raise exception 'Filtro de inspector incorrecto'; end if;
  r := public.actas_supervision_listar(t.a, t.token, '2026-04-03', '2026-04-03', 'recientes', 15, 0);
  if (r->>'total')::int <> 1 or r->'filas'->0->>'titulo' <> t.token || ' Alfa' then raise exception 'Filtro de fecha incorrecto'; end if;
  if (public.actas_supervision_listar(t.a, '%', null, null, 'recientes', 15, 0)->>'total')::int <> 0 then raise exception 'La búsqueda no escapa comodines'; end if;
  rechazado := false;
  begin perform public.actas_supervision_listar(null, '', '2026-04-04', '2026-04-03'); exception when raise_exception then rechazado := true; end;
  if not rechazado then raise exception 'Se aceptó un rango de fechas inválido'; end if;
  perform public.simular_iniciar(t.a);
  rechazado := false;
  begin perform public.actas_supervision_listar(); exception when raise_exception then rechazado := true; end;
  if not rechazado then raise exception 'La simulación areal accede a supervisión distrital'; end if;
  perform public.simular_salir();
  perform set_config('request.jwt.claim.sub', t.a::text, true);
  rechazado := false;
  begin perform public.actas_supervision_inspectores(); exception when raise_exception then rechazado := true; end;
  if not rechazado then raise exception 'Areal accede al selector distrital'; end if;
  rechazado := false;
  begin perform public.actas_supervision_listar(); exception when raise_exception then rechazado := true; end;
  if not rechazado then raise exception 'Areal accede al listado distrital'; end if;
  perform set_config('request.jwt.claim.sub', t.escolar::text, true);
  rechazado := false;
  begin perform public.actas_supervision_listar(); exception when raise_exception then rechazado := true; end;
  if not rechazado then raise exception 'Escolar accede al listado distrital'; end if;
end $$;
reset role;
-- El membrete se lee en supervisión aunque el usuario no tenga permiso avanzado.
select set_config('request.jwt.claim.sub', '', true);
update public.profiles set permiso_avanzado = false where id = (select d from supervision_actas_test);
insert into public.actas_configuracion(id, membrete) values (true, 'Membrete de prueba')
  on conflict (id) do update set membrete = excluded.membrete;
set local role authenticated;
do $$ begin
  perform set_config('request.jwt.claim.sub', (select d::text from supervision_actas_test), true);
  if (select membrete from public.actas_configuracion where id) <> 'Membrete de prueba' then raise exception 'El distrital sin permiso avanzado no lee el membrete'; end if;
  update public.actas_configuracion set membrete = 'No permitido' where id;
  if found then raise exception 'El distrital sin permiso avanzado puede modificar el membrete'; end if;
end $$;
reset role;
select 'ok supervision_actas';
