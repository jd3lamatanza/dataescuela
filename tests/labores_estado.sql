-- Ejecutar después de 0140_labores_pin_safeupdate.sql dentro de una transacción revertida.
create temporary table le_ids as
select (select id from public.profiles order by id limit 1) as distrital,
       (select id from public.profiles order by id limit 1 offset 1) as areal,
       null::bigint as labor;
grant select, update on le_ids to authenticated;
delete from public.simulaciones where actor_id in (select distrital from le_ids union select areal from le_ids);
update public.profiles set role = 'distrital', active = true where id = (select distrital from le_ids);
update public.profiles set role = 'areal', active = true where id = (select areal from le_ids);
delete from public.labores_pin where id = true;

set local role authenticated;
do $$
declare r text; lid bigint; c text; n int;
  cat_ bigint[] := array(select (select min(id) from public.catalogos where coleccion = x) from unnest(array['labor_lugar','labor_tipo','labor_dimension','labor_evento']) x);
begin
  perform set_config('request.jwt.claim.sub', (select areal::text from le_ids), true);
  lid := public.labor_guardar(null, current_date, cat_[1], cat_[2], cat_[3], 'Prueba', cat_[4]);
  update le_ids set labor = lid where areal is not null;
  if (select estado from public.labores where id = lid) <> 'Pendiente' then raise exception 'No nace Pendiente'; end if;
  if public.labor_pin_configurado() then raise exception 'Areal no debe ver el PIN'; end if;
  begin perform public.labor_estado_cambiar(lid, 'Vista por JD3', null, '1234'); raise exception 'Areal cambió el estado'; exception when others then if sqlerrm <> 'Sin permiso' then raise; end if; end;
  begin perform public.labor_pin_guardar('1234'); raise exception 'Areal guardó el PIN'; exception when others then if sqlerrm <> 'Sin permiso' then raise; end if; end;

  perform set_config('request.jwt.claim.sub', (select distrital::text from le_ids), true);
  if public.labor_estado_cambiar(lid, 'Vista por JD3', null, '1234') not like 'Todavía no hay un PIN%' then raise exception 'Sin PIN debe rechazar'; end if;
  if public.labor_pin_guardar('12') is null then raise exception 'PIN corto aceptado'; end if;
  if public.labor_pin_guardar('1234') is not null then raise exception 'No guardó el PIN'; end if;
  if not public.labor_pin_configurado() then raise exception 'PIN no figura configurado'; end if;
  if public.labor_pin_guardar('9999') is null then raise exception 'Cambió el PIN sin el anterior'; end if;
  if public.labor_pin_guardar('5678', '1234') is not null then raise exception 'No cambió el PIN con el anterior correcto'; end if;
  if public.labor_pin_guardar('1234', '5678') is not null then raise exception 'No restauró el PIN de prueba'; end if;
  if public.labor_estado_cambiar(lid, 'Observada', '  ', '1234') is null then raise exception 'Observada sin comentario'; end if;
  if public.labor_estado_cambiar(lid, 'Pendiente', null, '1234') is null then raise exception 'Pendiente sin comentario'; end if;
  if public.labor_estado_cambiar(lid, 'Otro', 'x', '1234') is null then raise exception 'Estado inválido aceptado'; end if;
  if public.labor_estado_cambiar(lid, 'Observada', 'Falta firma', '0000') <> 'PIN incorrecto.' then raise exception 'PIN incorrecto aceptado'; end if;
  if (select estado from public.labores where id = lid) <> 'Pendiente' then raise exception 'Cambió con PIN incorrecto'; end if;
  if public.labor_estado_cambiar(lid, 'Observada', 'Falta firma', '1234') is not null then raise exception 'No cambió a Observada'; end if;
  if public.labor_estado_cambiar(lid, 'Vista por JD3', null, '1234') is not null then raise exception 'Vista sin comentario debe permitirse'; end if;
  if (select count(*) from public.labor_historial where labor_id = lid and tipo = 'estado') <> 2 then raise exception 'Historial incompleto'; end if;

  perform set_config('request.jwt.claim.sub', (select areal::text from le_ids), true);
  if (select estado from public.labores where id = lid) <> 'Vista por JD3' then raise exception 'Areal no ve el estado'; end if;
  if not exists (select 1 from public.notifications where url = '/labores?labor=' || lid and user_id = (select areal from le_ids)) then raise exception 'Sin aviso al inspector'; end if;
  perform public.labor_guardar(lid, current_date, cat_[1], cat_[2], cat_[3], 'Prueba editada', cat_[4]);
  if (select estado from public.labores where id = lid) <> 'Pendiente' then raise exception 'La edición no vuelve a Pendiente'; end if;
  if not exists (select 1 from public.labor_historial where labor_id = lid and tipo = 'edicion') then raise exception 'Edición sin registro'; end if;
  if (select count(*) from public.labor_historial where labor_id = lid) <> 3 then raise exception 'Areal no ve el historial'; end if;

  perform set_config('request.jwt.claim.sub', (select distrital::text from le_ids), true);
  -- bloqueo tras 5 intentos fallidos
  for n in 1..5 loop perform public.labor_estado_cambiar(lid, 'Incompleta', 'x', '0000'); end loop;
  if public.labor_estado_cambiar(lid, 'Incompleta', 'x', '1234') not like 'PIN bloqueado%' then raise exception 'No bloqueó'; end if;
end $$;
reset role;
select 'ok' as resultado;
