-- Todos los usuarios pueden escribirse entre sí y cada mensaje muestra su hilo de conversación.
create or replace function public.correo_destinos()
returns table (buzon text, nombre text, rol text)
language sql stable security definer set search_path = public as $$
  select 'jd3'::text, 'Jefatura Distrital 3'::text, 'distrital'::text
  where public.app_role() in ('escolar', 'areal', 'eoe', 'eav', 'regional', 'admin')
  union all
  select p.id::text, p.name, p.role from public.profiles p
  where p.active and p.id <> public.eff_uid() and p.role <> 'distrital'
    and public.app_role() in ('distrital', 'escolar', 'areal', 'eoe', 'eav', 'regional', 'admin')
    and p.role in ('escolar', 'areal', 'eoe', 'eav', 'regional', 'admin')
  order by 2, 1
$$;

create or replace function public.correo_enviar(p_borrador bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare b text := public.correo_buzon_actual(); d public.correo_borradores; destinatario text;
  nuevo bigint; nombre text; n text;
begin
  if b is null then raise exception 'Sin permiso'; end if;
  select * into d from public.correo_borradores where id = p_borrador and buzon = b for update;
  if not found then raise exception 'Borrador no disponible'; end if;
  if length(trim(d.asunto)) = 0 or length(trim(d.cuerpo)) = 0 or cardinality(d.destinatarios) = 0 then
    raise exception 'Completá destinatarios, asunto y mensaje';
  end if;
  if d.respuesta_a is not null and not exists (
    select 1 from public.correo_copias where mensaje_id = d.respuesta_a and buzon = b
  ) then raise exception 'Mensaje original no disponible'; end if;
  foreach destinatario in array d.destinatarios loop
    if destinatario = b or not (
      exists (select 1 from public.correo_destinos() x where x.buzon = destinatario)
      or (d.respuesta_a is not null and exists (
        select 1 from public.correo_participantes(d.respuesta_a) x
        where x.buzon = destinatario and
          (destinatario = 'jd3' or exists (select 1 from public.profiles p where p.id::text = destinatario and p.active))
      ))
    ) then raise exception 'Uno o más destinatarios no están permitidos'; end if;
  end loop;
  select p.name || case when b = 'jd3' then ' · JD3' else '' end into nombre
  from public.profiles p where p.id = public.eff_uid() and p.active;
  if nombre is null then raise exception 'Usuario inactivo'; end if;
  insert into public.correo_mensajes(autor_id, autor_nombre, autor_buzon, asunto, cuerpo, respuesta_a)
  values(public.eff_uid(), nombre, b, trim(d.asunto), trim(d.cuerpo), d.respuesta_a) returning id into nuevo;
  for destinatario in select distinct unnest(d.destinatarios) loop
    select case when destinatario = 'jd3' then 'Jefatura Distrital 3' else p.name end
      into n from (select 1) x left join public.profiles p on p.id::text = destinatario;
    if n is null then raise exception 'Destinatario inexistente'; end if;
    insert into public.correo_destinatarios values(nuevo, destinatario, n);
    insert into public.correo_copias(mensaje_id, buzon, carpeta) values(nuevo, destinatario, 'recibidos');
  end loop;
  insert into public.correo_copias(mensaje_id, buzon, carpeta, leido_en) values(nuevo, b, 'enviados', now());
  update public.correo_adjuntos set mensaje_id = nuevo, borrador_id = null where borrador_id = d.id;
  delete from public.correo_borradores where id = d.id;
  return nuevo;
end $$;

-- Conversación completa del mensaje, limitada a los mensajes de los que el usuario tiene copia.
create or replace function public.correo_hilo(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b text := public.correo_buzon_actual(); resultado jsonb; ids bigint[];
begin
  if b is null then raise exception 'Sin permiso'; end if;
  if not exists (select 1 from public.correo_copias where mensaje_id = p_id and buzon = b) then raise exception 'Mensaje no disponible'; end if;
  with recursive arriba as (
    select m.id, m.respuesta_a from public.correo_mensajes m where m.id = p_id
    union all
    select m.id, m.respuesta_a from public.correo_mensajes m join arriba a on m.id = a.respuesta_a
  ), abajo as (
    select id from arriba where respuesta_a is null
    union
    select m.id from public.correo_mensajes m join abajo d on m.respuesta_a = d.id
  )
  select array_agg(id) into ids from abajo;
  update public.correo_copias set leido_en = coalesce(leido_en, now())
    where buzon = b and carpeta = 'recibidos' and mensaje_id = any (ids);
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'autor', m.autor_nombre, 'autor_buzon', m.autor_buzon,
    'asunto', m.asunto, 'cuerpo', m.cuerpo, 'fecha', m.creado_en, 'propio', m.autor_buzon = b,
    'destinatarios', coalesce((select jsonb_agg(jsonb_build_object('buzon', d.buzon, 'nombre', d.nombre))
      from public.correo_destinatarios d where d.mensaje_id = m.id), '[]'::jsonb),
    'adjuntos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombre, 'bytes', a.bytes))
      from public.correo_adjuntos a where a.mensaje_id = m.id), '[]'::jsonb)) order by m.creado_en, m.id), '[]'::jsonb)
  into resultado
  from public.correo_mensajes m
  where m.id = any (ids)
    and exists (select 1 from public.correo_copias c where c.mensaje_id = m.id and c.buzon = b);
  return resultado;
end $$;
revoke all on function public.correo_hilo(bigint) from anon, public;
grant execute on function public.correo_hilo(bigint) to authenticated;
