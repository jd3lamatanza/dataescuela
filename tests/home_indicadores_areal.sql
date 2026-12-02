-- Ejecutar después de 0117 dentro de una transacción que se revierte al finalizar.
create temporary table ha_test (insp uuid);
grant select on ha_test to authenticated;
do $$
declare
  cue text := 'ha' || substr(gen_random_uuid()::text, 1, 8); clave text := 'HA' || substr(gen_random_uuid()::text, 1, 6);
  u uuid := gen_random_uuid(); eid bigint := -9223372036854775341; est bigint; tipo bigint; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  lab bigint; d date := hoy;
begin
  insert into public.escuelas(id, cue, clave, nombre) values (eid, cue, clave, 'Escuela HA');
  perform public._crear_auth(u, u::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (u, 'ha-' || u::text, 'Inspector', 'areal');
  insert into public.inspectores(user_id, nombre, cuil, escuelas_asignadas) values (u, 'Inspector', '99123456780', array[clave]);
  select id into est from public.salida_estados where nombre = 'Pendiente';
  insert into public.salidas(user_id, cue, clave, escuela, titulo, fecha, destino, estado_id) values (u, cue, clave, 'Escuela HA', 'Salida', hoy, 'Museo', est);
  insert into public.contingencias(cue, tipos, suspension) values (cue, array['Duelo'], 'sin'), (cue, array['Otro'], 'sin');
  select id into tipo from public.evento_tipos where nombre = 'Agenda Anticipada' and rol = 'areal';
  while extract(isodow from d) > 5 loop d := d - 1; end loop;
  insert into public.eventos(fecha, tipo_id, nombre, user_id, rol, autor) values (d, tipo, 'Agenda test', u, 'areal', 'Inspector');
  insert into ha_test values (u);
end $$;
set local role authenticated;
do $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', (select insp from ha_test)::text, true);
  r := public.home_indicadores_areal();
  if (r->>'salidas')::int <> 1 or (r->>'contingencias')::int <> 1 or (r->>'agenda')::int <> 1 or (r->>'habiles')::int < 20 then raise exception '%', r; end if;
end $$;
select 'ok home_indicadores_areal';
