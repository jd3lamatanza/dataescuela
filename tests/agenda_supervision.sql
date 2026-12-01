-- Ejecutar después de 0108 y 0109 dentro de una transacción revertida.
create temporary table agenda_sup_test (a uuid, b uuid, insp uuid, otro uuid);
grant select on agenda_sup_test to authenticated;

do $$
declare
  cue_a text := 'sa' || substr(gen_random_uuid()::text, 1, 8); cue_b text := 'sb' || substr(gen_random_uuid()::text, 1, 8);
  clave_a text := 'SUPA' || substr(gen_random_uuid()::text, 1, 6); clave_b text := 'SUPB' || substr(gen_random_uuid()::text, 1, 6);
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); insp uuid := gen_random_uuid(); otro uuid := gen_random_uuid();
begin
  insert into public.escuelas(id, cue, clave, nombre) values (-9223372036854775301, cue_a, clave_a, 'Escuela A'), (-9223372036854775302, cue_b, clave_b, 'Escuela B');
  perform public._crear_auth(a, a::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (a, 'sa-' || a::text, 'A', 'escolar', cue_a);
  perform public._crear_auth(b, b::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (b, 'sa-' || b::text, 'B', 'escolar', cue_b);
  perform public._crear_auth(insp, insp::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (insp, 'si-' || insp::text, 'Insp', 'areal');
  insert into public.inspectores(user_id, nombre, cuil, escuelas_asignadas) values (insp, 'Insp', '99' || substr(insp::text, 1, 9), array[clave_a]);
  perform public._crear_auth(otro, otro::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (otro, 'so-' || otro::text, 'Otro', 'areal');
  insert into public.inspectores(user_id, nombre, cuil, escuelas_asignadas) values (otro, 'Otro', '98' || substr(otro::text, 1, 9), array[clave_b]);
  insert into agenda_sup_test values (a, b, insp, otro);
end $$;

set local role authenticated;
do $$
declare t record; tipo bigint; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; r record;
begin
  select * into t from agenda_sup_test;
  perform set_config('request.jwt.claim.sub', t.a::text, true);
  select id into tipo from public.agenda_tipos where nombre = 'Plenaria';
  perform public.agenda_equipo_guardar(null, hoy, '09:00', null, 'SUM', '', tipo, 'planificada', '');
  perform set_config('request.jwt.claim.sub', t.b::text, true);
  perform public.agenda_equipo_guardar(null, hoy, '10:00', null, 'SUM', '', tipo, 'planificada', '');

  perform set_config('request.jwt.claim.sub', t.insp::text, true);
  select * into r from public.agenda_supervision(hoy, hoy + 31);
  if (select count(*) from public.agenda_supervision(hoy, hoy + 31)) <> 1 or r.escuela <> 'Escuela A' or r.tipo <> 'Plenaria' then
    raise exception 'El inspector solo debe ver las escuelas asignadas';
  end if;
  if (select count(*) from public.agenda_tipos) <> 14 then raise exception 'El inspector debe ver los tipos'; end if;
  perform set_config('request.jwt.claim.sub', t.otro::text, true);
  if (select escuela from public.agenda_supervision(hoy, hoy + 31)) <> 'Escuela B' then raise exception 'Asignación incorrecta'; end if;
  perform set_config('request.jwt.claim.sub', t.a::text, true);
  begin perform public.agenda_supervision(hoy, hoy + 31); raise exception 'Escolar no supervisa';
  exception when others then if sqlerrm not like '%Sin permiso%' then raise; end if; end;
end $$;
select 'ok agenda_supervision';
