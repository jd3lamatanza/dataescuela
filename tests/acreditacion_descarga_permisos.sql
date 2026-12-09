-- Ejecutar después de 0124 dentro de una transacción revertida.
create temporary table descarga_test (distrital uuid, areal uuid, escolar uuid, otra uuid, eav uuid, evento uuid, otro_evento uuid, persona bigint, otra_persona bigint);
grant select on descarga_test to authenticated;
do $$
declare
  dis uuid := gen_random_uuid(); ar uuid := gen_random_uuid(); esc uuid := gen_random_uuid();
  otra uuid := gen_random_uuid(); eav uuid := gen_random_uuid(); ev uuid := gen_random_uuid(); ev2 uuid := gen_random_uuid();
  cue text := 'test-' || gen_random_uuid()::text; cue2 text := 'test-' || gen_random_uuid()::text;
  escuela bigint; escuela2 bigint; p bigint; p2 bigint;
begin
  perform public._crear_auth(dis, dis::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(ar, ar::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(esc, esc::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(otra, otra::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(eav, eav::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue, permiso_avanzado) values
    (dis, dis::text, 'Distrito ficticio', 'distrital', null, true),
    (ar, ar::text, 'Inspector ficticio', 'areal', null, false),
    (esc, esc::text, 'Escolar ficticio', 'escolar', cue, false),
    (otra, otra::text, 'Otra escuela ficticia', 'escolar', cue2, false),
    (eav, eav::text, 'EAV ficticio', 'eav', null, false);
  insert into public.escuelas(cue, clave, nombre) values (cue, cue, 'Escuela ficticia') returning id into escuela;
  insert into public.escuelas(cue, clave, nombre) values (cue2, cue2, 'Otra escuela') returning id into escuela2;
  insert into public.acreditacion_eventos(id, nombre, lugar, fecha, hora_inicio, hora_fin, descripcion) values
    (ev, 'Evento ficticio', 'Sala', current_date, '10:00', '11:00', 'Prueba'),
    (ev2, 'Otro evento', 'Sala', current_date, '10:00', '11:00', 'Prueba');
  insert into public.acreditacion_personas(evento_id, nombre, dni, cargo, escuela_id, email)
    values (ev, 'Persona ficticia', '99999881', 'Docente', escuela, 'prueba@abc.gob.ar') returning id into p;
  insert into public.acreditacion_personas(evento_id, nombre, dni, cargo, escuela_id, email)
    values (ev, 'Otra persona', '99999882', 'Docente', escuela2, 'prueba@abc.gob.ar') returning id into p2;
  insert into descarga_test values (dis, ar, esc, otra, eav, ev, ev2, p, p2);
end $$;
set local role authenticated;
do $$
declare t record;
begin
  select * into t from descarga_test;
  perform set_config('request.jwt.claim.sub', t.escolar::text, true);
  if not public.acreditacion_constancia_puede_ver(t.persona, t.evento)
     or public.acreditacion_constancia_puede_ver(t.otra_persona, t.evento)
     or public.acreditacion_constancia_puede_ver(t.persona, t.otro_evento) then
    raise exception 'Aislamiento escolar incorrecto';
  end if;
  perform set_config('request.jwt.claim.sub', t.areal::text, true);
  if not public.acreditacion_constancia_puede_ver(t.otra_persona, t.evento)
     or public.acreditacion_constancia_puede_ver(t.persona, t.otro_evento) then
    raise exception 'Acceso areal incorrecto';
  end if;
  perform set_config('request.jwt.claim.sub', t.distrital::text, true);
  if not public.acreditacion_constancia_puede_ver(t.persona, t.evento)
     or public.acreditacion_constancia_puede_ver(t.persona, t.otro_evento) then
    raise exception 'Acceso distrital incorrecto';
  end if;
  perform public.simular_iniciar(t.otra);
  if public.acreditacion_constancia_puede_ver(t.persona, t.evento)
     or not public.acreditacion_constancia_puede_ver(t.otra_persona, t.evento) then
    raise exception 'La simulación escolar debe respetar su escuela';
  end if;
  perform public.simular_salir();
  perform public.simular_iniciar(t.areal);
  if not public.acreditacion_constancia_puede_ver(t.persona, t.evento) then raise exception 'Simulación areal incorrecta'; end if;
  perform public.simular_salir();
  perform set_config('request.jwt.claim.sub', t.eav::text, true);
  if public.acreditacion_constancia_puede_ver(t.persona, t.evento) then raise exception 'EAV no debe descargar constancias'; end if;
end $$;
reset role;
select 'ok acreditacion_descarga_permisos';
