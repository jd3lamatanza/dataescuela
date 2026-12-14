-- Ejecutar dentro de una transacción revertida después de 0132_nube_conceptos.sql.
create temporary table nube_test_ids as
select (select id from public.profiles order by id limit 1) as distrito,
       (select id from public.profiles order by id limit 1 offset 1) as escuela,
       (select acceso from public.nube_pizarra where unica) as acceso;
grant select on nube_test_ids to anon, authenticated;
do $$ begin
  if exists (select 1 from nube_test_ids where distrito is null or escuela is null or acceso is null) then raise exception 'Faltan datos de prueba'; end if;
end $$;
delete from public.simulaciones where actor_id in (select distrito from nube_test_ids union select escuela from nube_test_ids);
update public.profiles set role = 'distrital', active = true where id = (select distrito from nube_test_ids);
update public.profiles set role = 'escolar', active = true where id = (select escuela from nube_test_ids);
delete from public.nube_palabras;
set local role authenticated;
do $$
declare b jsonb; rechazado boolean;
begin
  perform set_config('request.jwt.claim.sub', (select escuela::text from nube_test_ids), true);
  begin perform public.nube_admin_estado(); rechazado := false; exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Escolar pudo administrar'; end if;
  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_test_ids), true);
  perform public.nube_configurar(' Consigna ', 1, false, false);
  perform public.nube_accion('iniciar');
  b := public.nube_admin_estado();
  if b->>'consigna' <> 'Consigna' or not (b->>'abierta')::boolean or b->>'finaliza' is null then raise exception 'Inicio incorrecto'; end if;
  begin perform public.nube_configurar('Cambio', null, true, true); rechazado := false; exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Se cambió configuración durante actividad'; end if;
end $$;
set local role anon;
do $$
declare a uuid := (select acceso from nube_test_ids); rechazado boolean;
begin
  if not (public.nube_estado(a)->>'abierta')::boolean then raise exception 'Pizarra no visible'; end if;
  if public.nube_estado(gen_random_uuid()) is not null then raise exception 'Aceptó acceso incorrecto'; end if;
  perform public.nube_enviar(a, '00000000-0000-0000-0000-000000000001', ' Hola ');
  begin perform public.nube_enviar(a, '00000000-0000-0000-0000-000000000001', 'Otra'); rechazado := false; exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Aceptó una segunda palabra'; end if;
  begin perform public.nube_admin_estado(); rechazado := false; exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Anónimo pudo administrar'; end if;
  begin perform * from public.nube_palabras; rechazado := false; exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Anónimo accedió a la tabla'; end if;
end $$;
set local role authenticated;
do $$
declare a uuid := (select acceso from nube_test_ids); rechazado boolean; b jsonb;
begin
  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_test_ids), true);
  perform public.nube_accion('finalizar');
  begin perform public.nube_enviar(a, gen_random_uuid(), 'Fuera de horario'); rechazado := false; exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Aceptó una respuesta con la pizarra cerrada'; end if;
  perform public.nube_configurar('Nueva consigna', null, true, true);
  perform public.nube_accion('iniciar');
  perform public.nube_enviar(a, '00000000-0000-0000-0000-000000000001', 'Otra');
  begin perform public.nube_enviar(a, '00000000-0000-0000-0000-000000000001', '  HOLA  '); rechazado := false; exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Aceptó palabra repetida'; end if;
  b := public.nube_admin_estado();
  if jsonb_array_length(b->'palabras') <> 2 then raise exception 'No conservó las participaciones'; end if;
  perform public.nube_accion('borrar');
  if jsonb_array_length(public.nube_admin_estado()->'palabras') <> 0 then raise exception 'No borró las participaciones'; end if;
end $$;
reset role;
update public.nube_pizarra set abierta = true, finaliza = now() - interval '1 second' where unica;
set local role anon;
do $$
declare rechazado boolean; a uuid := (select acceso from nube_test_ids);
begin
  if (public.nube_estado(a)->>'abierta')::boolean then raise exception 'Pizarra vencida aparece abierta'; end if;
  begin perform public.nube_enviar(a, gen_random_uuid(), 'Vencido'); rechazado := false; exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Aceptó una respuesta vencida'; end if;
end $$;
