-- Ejecutar después de las migraciones 0096 a 0110, dentro de una transacción revertida.
create temp table eoe_trayectoria_test (
  escuela_a bigint, escuela_b bigint, cuenta_a uuid, cuenta_b uuid, integrante_a bigint, integrante_b bigint,
  sesion_a uuid, sesion_b uuid, legajo_a uuid, legajo_b uuid
);
grant select, update on eoe_trayectoria_test to authenticated;

do $$
declare
  escuela_a bigint := -9223372036854775401; escuela_b bigint := -9223372036854775402;
  cue_a text := 'tra' || substr(gen_random_uuid()::text, 1, 8);
  cue_b text := 'trb' || substr(gen_random_uuid()::text, 1, 8);
  cargo bigint := (select id from public.catalogos limit 1);
  miembro_a bigint; miembro_b bigint; cuenta_a uuid; cuenta_b uuid;
  sesion_a uuid := gen_random_uuid(); sesion_b uuid := gen_random_uuid();
begin
  insert into public.escuelas(id, cue, nombre) values (escuela_a, cue_a, 'ESC-A'), (escuela_b, cue_b, 'ESC-B');
  insert into public.equipo_orientacion(escuela_id, cargo_id, apellido_nombre) values (escuela_a, cargo, 'Integrante A') returning id into miembro_a;
  insert into public.equipo_orientacion(escuela_id, cargo_id, apellido_nombre) values (escuela_b, cargo, 'Integrante B') returning id into miembro_b;
  select id into cuenta_a from public.profiles where login = 'eoe' || cue_a;
  select id into cuenta_b from public.profiles where login = 'eoe' || cue_b;
  insert into auth.sessions(id, user_id) values (sesion_a, cuenta_a), (sesion_b, cuenta_b);
  insert into eoe_trayectoria_test(escuela_a, escuela_b, cuenta_a, cuenta_b, integrante_a, integrante_b, sesion_a, sesion_b)
    values (escuela_a, escuela_b, cuenta_a, cuenta_b, miembro_a, miembro_b, sesion_a, sesion_b);
end $$;
set local role authenticated;
do $$
declare t record; r jsonb; sol uuid; sol2 uuid; token text; perm uuid; vinc uuid; falla boolean; txt text; n int;
begin
  select * into t from eoe_trayectoria_test;
  -- Escuela A
  perform set_config('request.jwt.claim.sub', t.cuenta_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_a, 'session_id', t.sesion_a, 'role', 'authenticated')::text, true);
  perform public.eoe_pin_guardar(t.integrante_a, '111111');
  update eoe_trayectoria_test set legajo_a = public.eoe_legajo_crear('Ana Prueba Trayecto', '40111222');
  -- Escuela B
  perform set_config('request.jwt.claim.sub', t.cuenta_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_b, 'session_id', t.sesion_b, 'role', 'authenticated')::text, true);
  perform public.eoe_pin_guardar(t.integrante_b, '222222');
  update eoe_trayectoria_test set legajo_b = public.eoe_legajo_crear('Hermano Prueba', null);
  select * into t from eoe_trayectoria_test;

  falla := false;
  begin perform public.eoe_trayectoria_buscar('ab'); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'La búsqueda corta debe rechazarse'; end if;
  r := public.eoe_trayectoria_buscar('40111222');
  if jsonb_array_length(r->'legajos') <> 1 or r->'legajos'->0->>'escuela' <> 'ESC-A' or (r->'legajos'->0->>'propio')::boolean then raise exception 'Búsqueda por DNI incorrecta: %', r; end if;
  r := public.eoe_trayectoria_buscar('prueba ana');
  if jsonb_array_length(r->'legajos') <> 1 then raise exception 'Búsqueda por nombre incorrecta'; end if;
  if (r->'legajos'->0) ? 'ficha' then raise exception 'La búsqueda no debe mostrar el legajo'; end if;

  -- Solicitud de lectura
  sol := public.eoe_trayectoria_solicitar(t.legajo_a, 'lectura', 'Necesitamos antecedentes', null);
  falla := false;
  begin perform public.eoe_trayectoria_solicitar(t.legajo_a, 'lectura', null, null); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'No debe duplicar solicitudes pendientes'; end if;
  falla := false;
  begin perform public.eoe_trayectoria_solicitar(t.legajo_b, 'lectura', null, null); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'No debe solicitar su propio legajo'; end if;
  falla := false;
  begin perform public.eoe_compartido_abrir(t.legajo_a, t.integrante_b, '222222'); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'Sin permiso no debe abrir'; end if;
  falla := false;
  begin perform public.eoe_trayectoria_responder(sol, true, null, t.integrante_b, '222222'); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'Solo la escuela receptora responde'; end if;

  -- A responde
  perform set_config('request.jwt.claim.sub', t.cuenta_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_a, 'session_id', t.sesion_a, 'role', 'authenticated')::text, true);
  if (select count(*) from public.eoe_trayectoria_solicitudes() where direccion = 'recibida' and estado = 'pendiente') <> 1 then raise exception 'A no ve la solicitud'; end if;
  txt := public.eoe_trayectoria_responder(sol, true, 'Ok', t.integrante_a, '999999');
  if txt is distinct from 'PIN incorrecto.' then raise exception 'El PIN incorrecto debe rechazarse: %', txt; end if;
  if exists (select 1 from public.eoe_trayectoria_solicitudes() where id = sol and estado <> 'pendiente') then raise exception 'No debe resolver con PIN incorrecto'; end if;
  txt := public.eoe_trayectoria_responder(sol, true, 'Ok', t.integrante_a, '111111');
  if txt is not null then raise exception 'No pudo aceptar: %', txt; end if;
  select (x->>'id')::uuid into perm from jsonb_array_elements(public.eoe_trayectoria_permisos()->'concedidos') x limit 1;
  if perm is null then raise exception 'No hay permiso concedido'; end if;

  -- B lee
  perform set_config('request.jwt.claim.sub', t.cuenta_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_b, 'session_id', t.sesion_b, 'role', 'authenticated')::text, true);
  if (select count(*) from public.eoe_compartidos_listar()) <> 1 then raise exception 'B no ve el legajo compartido'; end if;
  r := public.eoe_compartido_abrir(t.legajo_a, t.integrante_b, '000000');
  if r->>'error' is null then raise exception 'PIN incorrecto debe fallar'; end if;
  r := public.eoe_compartido_abrir(t.legajo_a, t.integrante_b, '222222');
  token := r->>'token';
  r := public.eoe_compartido_detalle(t.legajo_a, token);
  if r->>'nombre' <> 'Ana Prueba Trayecto' or r ? 'auditoria' then raise exception 'Detalle compartido incorrecto: %', r; end if;
  falla := false;
  begin perform public.eoe_legajo_detalle(t.legajo_a, token); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'El token compartido no sirve para el detalle propio'; end if;
  falla := false;
  begin perform public.eoe_legajo_intervenir(t.legajo_a, token, current_date, 'x', t.integrante_b, '222222'); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'El acceso compartido es solo lectura'; end if;
  falla := false;
  begin perform public.eoe_legajo_ficha_guardar(t.legajo_a, token, '{}'::jsonb); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'No debe editar la ficha ajena'; end if;
  if (public.eoe_drive_info('legajo', t.legajo_a, token)->>'puede_subir')::boolean then raise exception 'No debe subir archivos'; end if;
  falla := false;
  begin perform public.eoe_permiso_retirar(perm, t.integrante_b, '222222'); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'Solo la escuela anfitriona retira el permiso'; end if;

  -- A edita la ficha y retira el permiso
  perform set_config('request.jwt.claim.sub', t.cuenta_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_a, 'session_id', t.sesion_a, 'role', 'authenticated')::text, true);
  r := public.eoe_legajo_abrir(t.legajo_a, t.integrante_a, '111111');
  perform public.eoe_legajo_ficha_guardar(t.legajo_a, r->>'token', jsonb_build_object('nacionalidad', 'Argentino', 'condicion_escolar', 'Vinculado',
    'perimetral', true, 'perimetral_vencimiento', '2030-01-01', 'perimetral_autorizados', 'Madre', 'email', 'a@b.com'));
  falla := false;
  begin perform public.eoe_legajo_ficha_guardar(t.legajo_a, r->>'token', jsonb_build_object('condicion_escolar', 'Otra')); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'La condición escolar debe validarse'; end if;
  falla := false;
  begin perform public.eoe_legajo_ficha_guardar(t.legajo_a, r->>'token', jsonb_build_object('inventado', 1)); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'Los campos desconocidos deben rechazarse'; end if;
  if (public.eoe_legajo_detalle(t.legajo_a, r->>'token')->'ficha'->>'perimetral_autorizados') <> 'Madre' then raise exception 'La ficha no se guardó'; end if;
  if not exists (select 1 from jsonb_array_elements(public.eoe_legajo_detalle(t.legajo_a, r->>'token')->'auditoria') a where a->>'accion' = 'apertura_compartida' and a->>'detalle' = 'ESC-B') then
    raise exception 'Falta la auditoría de apertura compartida';
  end if;
  -- B ve la ficha mientras tenga permiso
  perform set_config('request.jwt.claim.sub', t.cuenta_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_b, 'session_id', t.sesion_b, 'role', 'authenticated')::text, true);
  if (public.eoe_compartido_detalle(t.legajo_a, token)->'ficha'->>'nacionalidad') <> 'Argentino' then raise exception 'B no ve la ficha'; end if;
  perform set_config('request.jwt.claim.sub', t.cuenta_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_a, 'session_id', t.sesion_a, 'role', 'authenticated')::text, true);
  txt := public.eoe_permiso_retirar(perm, t.integrante_a, '000000');
  if txt is null then raise exception 'Retirar requiere PIN'; end if;
  txt := public.eoe_permiso_retirar(perm, t.integrante_a, '111111');
  if txt is not null then raise exception 'No pudo retirar: %', txt; end if;
  perform set_config('request.jwt.claim.sub', t.cuenta_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_b, 'session_id', t.sesion_b, 'role', 'authenticated')::text, true);
  falla := false;
  begin perform public.eoe_compartido_detalle(t.legajo_a, token); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'El permiso retirado debe cortar el acceso'; end if;
  if (select count(*) from public.eoe_compartidos_listar()) <> 0 then raise exception 'Debe desaparecer de compartidos'; end if;

  -- Vínculo de grupo familiar
  falla := false;
  begin perform public.eoe_trayectoria_solicitar(t.legajo_a, 'grupo_familiar', null, t.legajo_a); exception when raise_exception then falla := true; end;
  if not falla then raise exception 'El legajo propio debe ser de la escuela solicitante'; end if;
  sol2 := public.eoe_trayectoria_solicitar(t.legajo_a, 'grupo_familiar', 'Son hermanos', t.legajo_b);
  perform set_config('request.jwt.claim.sub', t.cuenta_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_a, 'session_id', t.sesion_a, 'role', 'authenticated')::text, true);
  txt := public.eoe_trayectoria_responder(sol2, true, null, t.integrante_a, '111111');
  if txt is not null then raise exception 'No pudo vincular: %', txt; end if;
  r := public.eoe_legajo_abrir(t.legajo_a, t.integrante_a, '111111');
  if (select count(*) from public.eoe_vinculos_legajo(t.legajo_a, r->>'token')) <> 1 then raise exception 'A no ve el vínculo'; end if;
  select (x->>'id')::uuid into vinc from jsonb_array_elements(public.eoe_trayectoria_permisos()->'vinculos') x limit 1;
  perform set_config('request.jwt.claim.sub', t.cuenta_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_b, 'session_id', t.sesion_b, 'role', 'authenticated')::text, true);
  r := public.eoe_trayectoria_buscar('40111222');
  if not (r->'legajos'->0->>'vinculado')::boolean then raise exception 'La búsqueda debe marcar el vínculo'; end if;
  txt := public.eoe_vinculo_retirar(vinc, t.integrante_b, '222222');
  if txt is not null then raise exception 'B no pudo retirar el vínculo: %', txt; end if;
  if jsonb_array_length(public.eoe_trayectoria_permisos()->'vinculos') <> 0 then raise exception 'El vínculo debe retirarse'; end if;

  -- Rechazo sin PIN
  sol := public.eoe_trayectoria_solicitar(t.legajo_a, 'lectura', null, null);
  perform set_config('request.jwt.claim.sub', t.cuenta_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t.cuenta_a, 'session_id', t.sesion_a, 'role', 'authenticated')::text, true);
  txt := public.eoe_trayectoria_responder(sol, false, 'No corresponde', null, null);
  if txt is not null then raise exception 'El rechazo no requiere PIN'; end if;
  if jsonb_array_length(public.eoe_trayectoria_permisos()->'concedidos') <> 0 then raise exception 'El rechazo no concede acceso'; end if;
  raise notice 'ok eoe_trayectoria';
end $$;
select 'ok eoe_trayectoria' as resultado;
