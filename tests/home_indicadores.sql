-- Ejecutar después de 0115 dentro de una transacción que se revierte al finalizar.
create temporary table hi_test (escolar uuid, eoe uuid);
grant select on hi_test to authenticated;
do $$
declare
  cue text := 'hi' || substr(gen_random_uuid()::text, 1, 8);
  esc uuid := gen_random_uuid(); ori uuid := gen_random_uuid();
  eid bigint := -9223372036854775331; cargo bigint; tipo bigint; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  lun date;
begin
  insert into public.escuelas(id, cue, clave, nombre, localidad) values (eid, cue, 'HI' || substr(gen_random_uuid()::text, 1, 6), 'Escuela HI', 'Loc');
  insert into public.catalogos(coleccion, nombre) values ('cargo_directivo', 'Director Test')
    on conflict (coleccion, nombre) do update set activo = true returning id into cargo;
  insert into public.equipo_directivo(escuela_id, cargo_id, apellido_nombre, cuil, email, activo) values (eid, cargo, 'X', '20123456789', 'a@b.c', true);
  perform public._crear_auth(esc, esc::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (esc, 'hi-' || esc::text, 'Escolar', 'escolar', cue);
  perform public._crear_auth(ori, ori::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (ori, 'hj-' || ori::text, 'EOE', 'eoe', cue);
  select id into tipo from public.agenda_tipos where ambito = 'directivo' limit 1;
  lun := date_trunc('month', hoy)::date; while extract(isodow from lun) > 5 loop lun := lun + 1; end loop;
  -- dos eventos el mismo día hábil cuentan un día; uno en fin de semana no cuenta
  insert into public.agenda_eventos(ambito, cue, fecha, hora, lugar, tipo_id, condicion, creado_por) values
    ('directivo', cue, lun, '10:00', 'Aula', tipo, 'planificada', esc), ('directivo', cue, lun, '11:00', 'Aula', tipo, 'planificada', esc);
  insert into hi_test values (esc, ori);
end $$;
set local role authenticated;
do $$
declare t record; r jsonb;
begin
  select * into t from hi_test;
  perform set_config('request.jwt.claim.sub', t.escolar::text, true);
  r := public.home_indicadores();
  if r->>'ambito' <> 'directivo' or (r->'agenda'->>'cargados')::int <> 1 or (r->'agenda'->>'habiles')::int < 20 then raise exception 'agenda %', r; end if;
  if (r->'datos'->'ficha'->>0)::int <> 2 or (r->'datos'->'directivo'->>0)::int <> 2 or (r->'datos'->'eoe'->>1)::int <> 6 then raise exception 'datos %', r; end if;
  perform set_config('request.jwt.claim.sub', t.eoe::text, true);
  r := public.home_indicadores();
  if r->>'ambito' <> 'eoe' or (r->'agenda'->>'cargados')::int <> 0 then raise exception 'eoe %', r; end if;
end $$;
select 'ok home_indicadores';
