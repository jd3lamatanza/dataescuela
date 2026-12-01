-- Ejecutar después de 0108 dentro de una transacción revertida.
create temporary table agenda_test (cue_a text, cue_b text, a uuid, b uuid, eoe uuid);
grant select on agenda_test to authenticated;

do $$
declare
  cue_a text := 'ag' || substr(gen_random_uuid()::text, 1, 8);
  cue_b text := 'ag' || substr(gen_random_uuid()::text, 1, 8);
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); eoe uuid;
begin
  perform public._crear_auth(a, a::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values(a, 'ag-' || a::text, 'A', 'escolar', cue_a);
  perform public._crear_auth(b, b::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values(b, 'ag-' || b::text, 'B', 'escolar', cue_b);
  select id into eoe from public.profiles where role = 'eoe' limit 1;
  insert into agenda_test values(cue_a, cue_b, a, b, eoe);
  if (select count(*) from public.agenda_tipos where ambito = 'directivo') <> 14 then raise exception 'Faltan tipos de evento'; end if;
end $$;

set local role authenticated;
do $$
declare
  t record; tipo bigint; id1 bigint; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  select * into t from agenda_test;
  perform set_config('request.jwt.claim.sub', t.a::text, true);
  select id into tipo from public.agenda_tipos where nombre = 'Plenaria';
  id1 := public.agenda_equipo_guardar(null, hoy + 10, '09:00', '10:30', 'SUM', 'Directivos', tipo, 'planificada', 'obs');
  begin
    perform public.agenda_equipo_guardar(null, hoy + 1, '09:00', null, 'SUM', '', tipo, 'emergente', '');
    raise exception 'No debe crear emergentes anticipados';
  exception when others then if sqlerrm not like '%emergente%' then raise; end if; end;
  perform public.agenda_equipo_guardar(null, hoy, '09:00', null, 'Dirección', '', tipo, 'emergente', '');
  begin
    perform public.agenda_equipo_guardar(id1, hoy + 10, '09:00', null, 'SUM', '', tipo, 'emergente', '');
    raise exception 'No debe pasar a emergente anticipado';
  exception when others then if sqlerrm not like '%emergente%' then raise; end if; end;
  begin
    perform public.agenda_equipo_guardar(null, hoy, '10:00', '09:00', 'SUM', '', tipo, 'planificada', '');
    raise exception 'Hora de fin inválida';
  exception when others then if sqlerrm not like '%posterior%' then raise; end if; end;
  perform public.agenda_equipo_guardar(id1, hoy + 11, '09:00', null, 'SUM 2', '', tipo, 'planificada', '');
  if (select count(*) from public.agenda_eventos) <> 2 then raise exception 'Solo debe ver los eventos de su escuela'; end if;

  perform set_config('request.jwt.claim.sub', t.b::text, true);
  if (select count(*) from public.agenda_eventos) <> 0 then raise exception 'Otra escuela no debe ver la agenda'; end if;
  begin
    perform public.agenda_equipo_guardar(id1, hoy + 12, '09:00', null, 'Otro lugar', 'x', tipo, 'planificada', '');
    raise exception 'No debe editar eventos ajenos';
  exception when others then if sqlerrm not like '%no encontrado%' then raise; end if; end;
  begin
    perform public.agenda_equipo_eliminar(id1);
    raise exception 'No debe eliminar eventos ajenos';
  exception when others then if sqlerrm not like '%no encontrado%' then raise; end if; end;

  perform set_config('request.jwt.claim.sub', t.a::text, true);
  perform public.agenda_equipo_eliminar(id1);
  if (select count(*) from public.agenda_eventos) <> 1 then raise exception 'No se eliminó el evento'; end if;

  if t.eoe is not null then
    perform set_config('request.jwt.claim.sub', t.eoe::text, true);
    begin
      perform public.agenda_equipo_guardar(null, hoy, '09:00', null, 'SUM', '', tipo, 'planificada', '');
      raise exception 'EOE aún no gestiona agenda';
    exception when others then if sqlerrm not like '%Sin permiso%' then raise; end if; end;
  end if;
end $$;
select 'ok agenda_equipos';
