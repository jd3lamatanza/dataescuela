-- Ejecutar después de 0139_mensajes_hilo.sql dentro de una transacción revertida.
create temporary table mh_ids as
select (select id from public.profiles order by id limit 1) as a,
       (select id from public.profiles order by id limit 1 offset 1) as b,
       (select id from public.profiles order by id limit 1 offset 2) as c,
       null::bigint as m1, null::bigint as m2, null::bigint as m3;
grant select, update on mh_ids to authenticated;
delete from public.simulaciones where actor_id in (select a from mh_ids union select b from mh_ids union select c from mh_ids);
update public.profiles set role = 'escolar', active = true where id = (select a from mh_ids);
update public.profiles set role = 'eav', active = true where id = (select b from mh_ids);
update public.profiles set role = 'admin', active = true where id = (select c from mh_ids);

set local role authenticated;
do $$
declare bor bigint; h jsonb; r int;
begin
  perform set_config('request.jwt.claim.sub', (select a::text from mh_ids), true);
  if not exists (select 1 from public.correo_destinos() where buzon = (select b::text from mh_ids)) then raise exception 'Escolar no ve a eav'; end if;
  if not exists (select 1 from public.correo_destinos() where buzon = (select c::text from mh_ids)) then raise exception 'Escolar no ve a admin'; end if;
  bor := public.correo_guardar_borrador(null, 'Hola', 'Primero', array[(select b::text from mh_ids)], null);
  update mh_ids set m1 = public.correo_enviar(bor);

  perform set_config('request.jwt.claim.sub', (select b::text from mh_ids), true);
  if not exists (select 1 from public.correo_destinos() where buzon = (select c::text from mh_ids)) then raise exception 'EAV no ve a admin'; end if;
  bor := public.correo_guardar_borrador(null, 'Re: Hola', 'Segundo', array[(select a::text from mh_ids), (select c::text from mh_ids)], (select m1 from mh_ids));
  update mh_ids set m2 = public.correo_enviar(bor);

  perform set_config('request.jwt.claim.sub', (select a::text from mh_ids), true);
  h := public.correo_hilo((select m1 from mh_ids));
  if jsonb_array_length(h) <> 2 or (h->0->>'cuerpo') <> 'Primero' or (h->1->>'cuerpo') <> 'Segundo' then raise exception 'Hilo incorrecto: %', h; end if;
  if not (h->0->>'propio')::boolean then raise exception 'Falta marca propio'; end if;
  select count(*) into r from public.correo_listar('recibidos') where leido = false;
  if r <> 0 then raise exception 'El hilo no se marcó como leído'; end if;

  -- admin solo recibió la respuesta: ve únicamente ese mensaje, no el original
  perform set_config('request.jwt.claim.sub', (select c::text from mh_ids), true);
  h := public.correo_hilo((select m2 from mh_ids));
  if jsonb_array_length(h) <> 1 then raise exception 'Se filtró un mensaje ajeno: %', h; end if;
  begin perform public.correo_hilo((select m1 from mh_ids)); raise exception 'Hilo ajeno visible'; exception when others then if sqlerrm <> 'Mensaje no disponible' then raise; end if; end;
end $$;
reset role;
select 'ok' as resultado;
