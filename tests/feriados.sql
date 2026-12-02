-- Ejecutar después de 0118 dentro de una transacción que se revierte al finalizar.
create temporary table fer_test (avanzado uuid, comun uuid);
grant select on fer_test to authenticated;
do $$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
begin
  perform public._crear_auth(a, a::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, permiso_avanzado) values (a, 'fa-' || a::text, 'Avanzado', 'distrital', true);
  perform public._crear_auth(b, b::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (b, 'fb-' || b::text, 'Común', 'distrital');
  insert into fer_test values (a, b);
end $$;
set local role authenticated;
do $$
declare t record; r jsonb; id1 bigint; fallo boolean;
begin
  select * into t from fer_test;
  perform set_config('request.jwt.claim.sub', t.comun::text, true);
  begin perform public.feriado_guardar(null, '2099-05-01', 'Test', 'feriado'); fallo := false; exception when others then fallo := true; end;
  if not fallo then raise exception 'sin permiso avanzado no debe escribir'; end if;

  perform set_config('request.jwt.claim.sub', t.avanzado::text, true);
  id1 := public.feriado_guardar(null, '2099-05-01', 'Día manual', 'asueto');
  r := public.feriados_importar(2099, '[{"fecha":"2099-01-01","nombre":"Año nuevo","tipo":"inamovible"},{"fecha":"2099-03-23","nombre":"Puente","tipo":"puente"}]');
  if (r->>'importados')::int <> 2 then raise exception '%', r; end if;
  r := public.feriados_importar(2099, '[{"fecha":"2099-01-01","nombre":"Año nuevo","tipo":"inamovible"}]');
  if (r->>'eliminados')::int <> 1 then raise exception 'debe quitar el puente: %', r; end if;
  if not exists (select 1 from public.feriados where id = id1 and origen = 'manual' and tipo = 'asueto') then raise exception 'el manual debe conservarse'; end if;
  begin perform public.feriado_guardar(null, '2099-05-01', 'día MANUAL', 'feriado'); fallo := false; exception when others then fallo := true; end;
  if not fallo then raise exception 'duplicado'; end if;
  begin perform public.feriados_importar(2099, '[{"fecha":"2098-01-01","nombre":"Otro año","tipo":""}]'); fallo := false; exception when others then fallo := true; end;
  if not fallo then raise exception 'año distinto'; end if;
  perform public.feriado_eliminar(id1);
end $$;
select 'ok feriados';
