-- Ejecutar dentro de una transacción revertida después de 0135_nube_bloquear_espacios.sql.
create temporary table nube_espacios_ids as
select (select id from public.profiles order by id limit 1) as distrito,
       (select id from public.profiles order by id limit 1 offset 1) as escuela,
       (select acceso from public.nube_pizarra where unica) as acceso,
       gen_random_uuid() as participante;
grant select on nube_espacios_ids to anon, authenticated;
do $$ begin
  if exists (select 1 from nube_espacios_ids where distrito is null or escuela is null or acceso is null) then raise exception 'Faltan datos de prueba'; end if;
  if has_function_privilege('anon', 'public.nube_configurar_v2(text,integer,boolean,boolean,boolean)', 'EXECUTE') then raise exception 'Anon puede configurar la pizarra'; end if;
end $$;
delete from public.simulaciones where actor_id in (select distrito from nube_espacios_ids union select escuela from nube_espacios_ids);
update public.profiles set role = 'distrital', active = true where id = (select distrito from nube_espacios_ids);
update public.profiles set role = 'escolar', active = true where id = (select escuela from nube_espacios_ids);
update public.nube_pizarra set abierta = false, finaliza = null where unica;

set local role authenticated;
do $$
declare b jsonb; rechazado boolean;
begin
  perform set_config('request.jwt.claim.sub', (select escuela::text from nube_espacios_ids), true);
  begin
    perform public.nube_configurar_v2('Prueba', null, true, true, true);
    rechazado := false;
  exception when others then rechazado := sqlerrm = 'Sin permiso'; end;
  if not rechazado then raise exception 'Escolar pudo modificar la opción'; end if;

  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_espacios_ids), true);
  begin
    perform public.nube_configurar_v2('Prueba', null, true, true, null);
    rechazado := false;
  exception when others then rechazado := sqlerrm = 'Configuración inválida.'; end;
  if not rechazado then raise exception 'Se aceptó una opción nula'; end if;
  perform public.nube_configurar_v2('Prueba', null, true, true, true);
  perform public.nube_configurar('Prueba anterior', null, true, true);
  b := public.nube_admin_estado();
  if not (b->>'bloquear_espacios')::boolean then raise exception 'No se conservó la configuración'; end if;
  if not (public.nube_estado((select acceso from nube_espacios_ids))->>'bloquear_espacios')::boolean then raise exception 'El estado público no informa la opción'; end if;
  perform public.nube_accion('iniciar');
  begin
    perform public.nube_configurar_v2('Cambio', null, true, true, false);
    rechazado := false;
  exception when others then rechazado := sqlerrm like 'Finalizá la pizarra%'; end;
  if not rechazado then raise exception 'Se cambió la opción mientras estaba abierta'; end if;
end $$;

set local role anon;
do $$
declare a uuid := (select acceso from nube_espacios_ids); p uuid := (select participante from nube_espacios_ids); rechazado boolean;
begin
  perform public.nube_enviar(a, p, 'Escuela');
  perform public.nube_enviar(a, p, 'Niñez');
  begin
    perform public.nube_enviar(a, p, 'trabajo en equipo');
    rechazado := false;
  exception when others then rechazado := sqlerrm = 'Escribí una sola palabra, sin espacios.'; end;
  if not rechazado then raise exception 'Se aceptó una frase con espacios'; end if;
  begin
    perform public.nube_enviar(a, p, 'trabajo' || chr(9) || 'equipo');
    rechazado := false;
  exception when others then rechazado := sqlerrm = 'Escribí una sola palabra, sin espacios.'; end;
  if not rechazado then raise exception 'Se aceptó una frase con tabulación'; end if;
  begin
    perform public.nube_enviar(a, p, 'trabajo' || chr(160) || 'equipo');
    rechazado := false;
  exception when others then rechazado := sqlerrm = 'Escribí una sola palabra, sin espacios.'; end;
  if not rechazado then raise exception 'Se aceptó una frase con espacio no separable'; end if;
end $$;

set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_espacios_ids), true);
  perform public.nube_accion('finalizar');
  perform public.nube_configurar_v2('Prueba', null, true, true, false);
  if (public.nube_admin_estado()->>'bloquear_espacios')::boolean then raise exception 'No se desactivó la opción'; end if;
  perform public.nube_accion('iniciar');
end $$;
set local role anon;
do $$
begin
  perform public.nube_enviar((select acceso from nube_espacios_ids), (select participante from nube_espacios_ids), 'trabajo en equipo');
end $$;
