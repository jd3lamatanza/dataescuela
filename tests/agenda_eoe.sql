-- Ejecutar después de 0108, 0109 y 0111 dentro de una transacción revertida.
create temporary table agenda_eoe_test (eoe uuid, dir uuid, psi uuid, otro uuid);
grant select on agenda_eoe_test to authenticated;

do $$
declare
  cue_a text := 'ea' || substr(gen_random_uuid()::text, 1, 8); clave_a text := 'EOEA' || substr(gen_random_uuid()::text, 1, 6);
  e uuid := gen_random_uuid(); d uuid := gen_random_uuid(); psi uuid := gen_random_uuid(); otro uuid := gen_random_uuid();
  mod_psi bigint; mod_otra bigint;
begin
  select id into mod_psi from public.modalidades_inspeccion where lower(nombre) like 'psicolog%';
  select id into mod_otra from public.modalidades_inspeccion where lower(nombre) not like 'psicolog%' limit 1;
  insert into public.escuelas(id, cue, clave, nombre) values (-9223372036854775311, cue_a, clave_a, 'Escuela EOE');
  perform public._crear_auth(e, e::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (e, 'ee-' || e::text, 'EOE', 'eoe', cue_a);
  perform public._crear_auth(d, d::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (d, 'ed-' || d::text, 'Dir', 'escolar', cue_a);
  perform public._crear_auth(psi, psi::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (psi, 'ep-' || psi::text, 'Psi', 'areal');
  insert into public.inspectores(user_id, nombre, cuil, modalidad_id, escuelas_asignadas) values (psi, 'Psi', '97' || substr(psi::text, 1, 9), mod_psi, array[clave_a]);
  perform public._crear_auth(otro, otro::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (otro, 'eo-' || otro::text, 'Otro', 'areal');
  insert into public.inspectores(user_id, nombre, cuil, modalidad_id, escuelas_asignadas) values (otro, 'Otro', '96' || substr(otro::text, 1, 9), mod_otra, array[clave_a]);
  insert into agenda_eoe_test values (e, d, psi, otro);
end $$;

set local role authenticated;
do $$
declare t record; tipo bigint; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; id_ev bigint;
begin
  select * into t from agenda_eoe_test;
  perform set_config('request.jwt.claim.sub', t.eoe::text, true);
  select id into tipo from public.agenda_tipos where nombre = 'Mesa de Inclusión' and ambito = 'eoe';
  id_ev := public.agenda_equipo_guardar(null, hoy + 3, '09:00', null, 'Sala', '', tipo, 'planificada', '');
  begin perform public.agenda_equipo_guardar(null, hoy + 3, '09:00', null, 'Sala', '', tipo, 'emergente', ''); raise exception 'Emergente anticipado';
  exception when others then if sqlerrm not like '%emergente%' then raise; end if; end;
  if (select count(*) from public.agenda_eventos) <> 1 then raise exception 'El EOE ve su agenda'; end if;

  perform set_config('request.jwt.claim.sub', t.dir::text, true);
  if (select count(*) from public.agenda_eventos) <> 0 then raise exception 'El directivo no debe ver la agenda del EOE'; end if;
  begin perform public.agenda_equipo_eliminar(id_ev); raise exception 'Directivo no elimina';
  exception when others then if sqlerrm not like '%no encontrado%' then raise; end if; end;

  perform set_config('request.jwt.claim.sub', t.psi::text, true);
  if (select count(*) from public.agenda_supervision(hoy, hoy + 31, 'eoe')) <> 1 then raise exception 'Psicología supervisa'; end if;
  if (select count(*) from public.agenda_supervision(hoy, hoy + 31)) <> 0 then raise exception 'Ámbitos separados'; end if;
  if not (public.mi_perfil() ->> 'psicologia')::boolean then raise exception 'Perfil psicología'; end if;

  perform set_config('request.jwt.claim.sub', t.otro::text, true);
  begin perform public.agenda_supervision(hoy, hoy + 31, 'eoe'); raise exception 'Otra modalidad no supervisa';
  exception when others then if sqlerrm not like '%Sin permiso%' then raise; end if; end;

  perform set_config('request.jwt.claim.sub', t.eoe::text, true);
  perform public.agenda_equipo_eliminar(id_ev);
end $$;
select 'ok agenda_eoe';
