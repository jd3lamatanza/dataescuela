-- Ejecutar después de 0120 dentro de una transacción que se revierte al finalizar.
create temporary table asd_test (dis uuid, esc uuid, cue text, lun date);
grant select on asd_test to authenticated;
do $$
declare
  cue text := 'sd' || substr(gen_random_uuid()::text, 1, 8); dis uuid := gen_random_uuid(); esc uuid := gen_random_uuid();
  tipo bigint; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; lun date;
begin
  insert into public.escuelas(id, cue, clave, nombre, nivel) values (-9223372036854775361, cue, 'SD' || substr(gen_random_uuid()::text, 1, 6), 'Escuela Zeta SD', 'Primaria');
  perform public._crear_auth(dis, dis::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (dis, 'sd-' || dis::text, 'Jefatura', 'distrital');
  perform public._crear_auth(esc, esc::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (esc, 'se-' || esc::text, 'Escolar', 'escolar', cue);
  select id into tipo from public.agenda_tipos where ambito = 'directivo' limit 1;
  lun := date_trunc('month', hoy)::date; while extract(isodow from lun) > 5 loop lun := lun + 1; end loop;
  insert into public.agenda_eventos(ambito, cue, fecha, hora, lugar, tipo_id, condicion, creado_por) values
    ('directivo', cue, lun, '10:00', 'Aula', tipo, 'planificada', esc), ('directivo', cue, lun, '11:00', 'Aula', tipo, 'planificada', esc);
  insert into asd_test values (dis, esc, cue, lun);
end $$;
set local role authenticated;
do $$
declare t record; r jsonb; fallo boolean;
begin
  select * into t from asd_test;
  perform set_config('request.jwt.claim.sub', t.esc::text, true);
  begin perform public.distrital_agenda_escuelas('directivo', t.lun); fallo := false; exception when others then fallo := true; end;
  if not fallo then raise exception 'solo distrital'; end if;

  perform set_config('request.jwt.claim.sub', t.dis::text, true);
  r := public.distrital_agenda_escuelas('directivo', t.lun, 'Zeta SD');
  if (r->>'total')::int <> 1 or (r->'filas'->0->>'eventos')::int <> 2 or (r->'filas'->0->>'dias')::int <> 1 then raise exception '%', r; end if;
  r := public.distrital_agenda_escuelas('eoe', t.lun, 'Zeta SD');
  if (r->'filas'->0->>'eventos')::int <> 0 then raise exception 'ámbito eoe %', r; end if;
  r := public.distrital_agenda_escuelas('directivo', t.lun, 'Zeta SD', '', 'sin');
  if (r->>'total')::int <> 0 then raise exception 'filtro sin %', r; end if;
  r := public.distrital_agenda_escuelas('directivo', t.lun, 'Zeta SD', 'Secundaria');
  if (r->>'total')::int <> 0 then raise exception 'filtro nivel %', r; end if;
  if (select count(*) from public.distrital_agenda_eventos('directivo', t.cue, t.lun, t.lun)) <> 2 then raise exception 'detalle'; end if;
end $$;
select 'ok agenda_supervision_distrital';
