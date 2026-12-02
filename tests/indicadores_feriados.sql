-- Ejecutar después de 0119 en una transacción que se revierte: un feriado quita un día hábil del denominador.
create temporary table if_test (insp uuid);
grant select on if_test to authenticated;
do $$
declare u uuid := gen_random_uuid(); cue text := 'if' || substr(gen_random_uuid()::text, 1, 8);
begin
  insert into public.escuelas(id, cue, clave, nombre) values (-9223372036854775351, cue, 'IF' || substr(gen_random_uuid()::text, 1, 6), 'Escuela IF');
  perform public._crear_auth(u, u::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (u, 'if-' || u::text, 'Inspector', 'areal');
  insert into public.inspectores(user_id, nombre, cuil, escuelas_asignadas) values (u, 'Inspector', '99123456781', '{}');
  insert into if_test values (u);
end $$;
set local role authenticated;
do $$
declare antes int; despues int; d date := (now() at time zone 'America/Argentina/Buenos_Aires')::date - 1;
begin
  perform set_config('request.jwt.claim.sub', (select insp from if_test)::text, true);
  antes := (public.home_indicadores_areal()->>'habiles')::int;
  reset role;
  while extract(isodow from d) > 5 loop d := d - 1; end loop;
  insert into public.feriados(fecha, nombre, tipo) values (d, 'Feriado test', 'feriado');
  set local role authenticated;
  despues := (public.home_indicadores_areal()->>'habiles')::int;
  if despues <> antes - 1 then raise exception 'esperaba % y fue %', antes - 1, despues; end if;
end $$;
select 'ok indicadores_feriados';
