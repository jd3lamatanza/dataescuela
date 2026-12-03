-- Ejecutar después de 0122 en una transacción que se revierte.
create temporary table envios_test (distrital uuid, escolar uuid, evento uuid, otro uuid, escuela bigint);
grant select on envios_test to authenticated;
do $$
declare
  dis uuid := gen_random_uuid(); esc uuid := gen_random_uuid();
  ev uuid := gen_random_uuid(); otro uuid := gen_random_uuid(); escuela bigint;
  persona bigint;
begin
  select id into escuela from public.escuelas limit 1;
  if escuela is null then raise exception 'Se necesita una escuela para la prueba'; end if;
  perform public._crear_auth(dis, dis::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(esc, esc::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values
    (dis, 'ed-' || dis::text, 'Distrital prueba', 'distrital'),
    (esc, 'ee-' || esc::text, 'Escolar prueba', 'escolar');
  insert into public.acreditacion_eventos(id, nombre, lugar, fecha, hora_inicio, hora_fin, descripcion, estado)
    values (ev, 'Evento prueba', 'Lugar', current_date, '10:00', '11:00', 'Prueba', 'finalizado'),
           (otro, 'Otro evento', 'Lugar', current_date, '10:00', '11:00', 'Prueba', 'finalizado');
  insert into public.acreditacion_personas(evento_id, nombre, dni, cargo, escuela_id, escuela_externa, email)
    values (ev, 'Externa principal', '99999101', 'Docente', null, 'Escuela externa', 'prueba@abc.gob.ar'),
           (ev, 'Externa adicional', '99999102', 'Docente', escuela, null, 'prueba@abc.gob.ar'),
           (ev, 'Solo distrital', '99999103', 'Docente', escuela, null, 'prueba@abc.gob.ar'),
           (otro, 'Otro evento', '99999104', 'Docente', null, 'Escuela externa', 'prueba@abc.gob.ar');
  select id into persona from public.acreditacion_personas where evento_id = ev and dni = '99999102';
  insert into public.acreditacion_escuelas_adicionales(persona_id, orden, cargo, escuela_id, escuela_externa)
    values (persona, 2, 'Docente', null, 'Escuela externa'),
           (persona, 3, 'Docente', null, 'Otra escuela externa');
  insert into public.acreditacion_personas(evento_id, nombre, dni, cargo, escuela_externa, email, envio_estado, constancia_enviada_en)
    values (ev, 'Ya enviada', '99999105', 'Docente', 'Escuela externa', 'prueba@abc.gob.ar', 'enviado', now());
  insert into public.acreditacion_personas(evento_id, nombre, dni, cargo, escuela_externa, email, envio_estado, envio_token, envio_iniciado_en)
    values (ev, 'En curso', '99999106', 'Docente', 'Escuela externa', 'prueba@abc.gob.ar', 'enviando', gen_random_uuid(), now()),
           (ev, 'Reintento incierto', '99999107', 'Docente', 'Escuela externa', 'prueba@abc.gob.ar', 'incierto', gen_random_uuid(), now());
  insert into envios_test values (dis, esc, ev, otro, escuela);
end $$;
set local role authenticated;
do $$
declare t record; n integer; denegado boolean := false;
begin
  select * into t from envios_test;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', t.distrital::text, true);
  select count(*) into n from public.acreditacion_candidatos_envio(t.evento, true);
  if n <> 3 then raise exception 'Candidatos externos esperados: 3, obtenidos: %', n; end if;
  if exists (
    select 1 from public.acreditacion_personas p
    where p.evento_id = t.evento and p.dni in ('99999101', '99999102', '99999107')
      and not exists (select 1 from public.acreditacion_candidatos_envio(t.evento, true) c where c.id = p.id)
  ) then raise exception 'Falta un candidato externo válido'; end if;
  select count(*) into n from public.acreditacion_candidatos_envio(t.evento, false);
  if n <> 4 then raise exception 'Candidatos totales esperados: 4, obtenidos: %', n; end if;
  perform set_config('request.jwt.claim.sub', t.escolar::text, true);
  begin
    perform public.acreditacion_candidatos_envio(t.evento, true);
  exception when others then denegado := true;
  end;
  if not denegado then raise exception 'El rol escolar no debe acceder a los candidatos'; end if;
end $$;
reset role;
insert into public.acreditacion_personas(evento_id, nombre, dni, cargo, escuela_externa, email)
  select t.otro, 'Persona prueba', (98000000 + g)::text, 'Docente', 'Escuela externa', 'prueba@abc.gob.ar'
  from envios_test t cross join generate_series(1, 105) g;
set local role authenticated;
do $$
declare t record; n integer;
begin
  select * into t from envios_test;
  perform set_config('request.jwt.claim.sub', t.distrital::text, true);
  select count(*) into n from public.acreditacion_candidatos_envio(t.otro, true);
  if n <> 100 then raise exception 'La tanda debe limitarse a 100, se obtuvieron %', n; end if;
end $$;
select 'ok acreditacion_envios_externos';
