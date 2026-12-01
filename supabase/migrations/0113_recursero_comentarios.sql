-- Recursero: observaciones del recurso y comentarios de los usuarios.
alter table public.recursos add column observaciones text not null default '' check (length(observaciones) <= 1000);

create table public.recurso_comentarios (
  id bigint generated always as identity primary key,
  recurso_id bigint not null references public.recursos(id) on delete cascade,
  usuario_id uuid not null references public.profiles(id) on delete cascade,
  texto text not null check (length(btrim(texto)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index recurso_comentarios_recurso_idx on public.recurso_comentarios (recurso_id, created_at);
alter table public.recurso_comentarios enable row level security;
revoke all on public.recurso_comentarios from public, anon, authenticated;

drop function public.recursos_listar();
drop function public.recurso_guardar(bigint, text, bigint, text, double precision, double precision, text, text, text);

create function public.recursos_listar()
returns table (
  id bigint, nombre text, categoria_id bigint, categoria text, direccion text, latitud double precision, longitud double precision,
  telefono text, email text, contacto text, observaciones text, comentarios bigint, cargado_por text, cargado_en timestamptz, promedio numeric, valoraciones bigint,
  mi_valoracion smallint, reportes bigint, reportado boolean, editable boolean
)
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := public._recurso_actor(); v_admin boolean := public.app_role() = 'admin';
begin
  return query
    select r.id, r.nombre, r.categoria_id, c.nombre, r.direccion, r.latitud, r.longitud, r.telefono, r.email, r.contacto, r.observaciones,
      (select count(*) from public.recurso_comentarios k where k.recurso_id = r.id),
      p.name || ' (' || case p.role when 'admin' then 'Administrador' when 'regional' then 'Regional' when 'distrital' then 'Distrital'
        when 'areal' then 'Areal' when 'escolar' then 'Escolar' when 'eav' then 'Escuela de Verano' when 'eoe' then 'Equipo de Orientación' else p.role end || ')',
      r.created_at,
      (select round(avg(v.estrellas), 1) from public.recurso_valoraciones v where v.recurso_id = r.id),
      (select count(*) from public.recurso_valoraciones v where v.recurso_id = r.id),
      (select v.estrellas from public.recurso_valoraciones v where v.recurso_id = r.id and v.usuario_id = v_uid),
      (select count(*) from public.recurso_reportes x where x.recurso_id = r.id),
      exists (select 1 from public.recurso_reportes x where x.recurso_id = r.id and x.usuario_id = v_uid),
      (v_admin or r.creado_por = v_uid)
    from public.recursos r
    join public.recurso_categorias c on c.id = r.categoria_id
    join public.profiles p on p.id = r.creado_por
    order by r.nombre, r.id;
end $$;

create function public.recurso_guardar(
  p_id bigint, p_nombre text, p_categoria bigint, p_direccion text, p_lat double precision, p_lng double precision,
  p_telefono text, p_email text, p_contacto text, p_obs text default ''
) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._recurso_actor(); v_id bigint; v_email text := btrim(coalesce(p_email, ''));
begin
  if length(btrim(coalesce(p_nombre, ''))) not between 3 and 150 then raise exception 'Completá el nombre'; end if;
  if not exists (select 1 from public.recurso_categorias where id = p_categoria) then raise exception 'Elegí una categoría'; end if;
  if length(btrim(coalesce(p_direccion, ''))) not between 3 and 250 then raise exception 'Completá la dirección'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Ubicá el recurso en el mapa';
  end if;
  if length(coalesce(p_telefono, '')) > 40 then raise exception 'El teléfono es demasiado largo'; end if;
  if length(coalesce(p_obs, '')) > 1000 then raise exception 'Las observaciones son demasiado largas'; end if;
  if length(coalesce(p_contacto, '')) > 150 then raise exception 'La persona de contacto es demasiado larga'; end if;
  if v_email <> '' and (length(v_email) > 200 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    raise exception 'El correo no es válido';
  end if;
  if p_id is null then
    if (select count(*) from public.recursos where creado_por = v_uid and created_at > now() - interval '1 day') >= 30 then
      raise exception 'Alcanzaste el límite diario de recursos cargados';
    end if;
    insert into public.recursos (nombre, categoria_id, direccion, latitud, longitud, telefono, email, contacto, observaciones, creado_por)
    values (btrim(p_nombre), p_categoria, btrim(p_direccion), p_lat, p_lng, btrim(coalesce(p_telefono, '')), v_email, btrim(coalesce(p_contacto, '')), btrim(coalesce(p_obs, '')), v_uid)
    returning id into v_id;
  else
    update public.recursos set nombre = btrim(p_nombre), categoria_id = p_categoria, direccion = btrim(p_direccion), latitud = p_lat, longitud = p_lng,
      telefono = btrim(coalesce(p_telefono, '')), email = v_email, contacto = btrim(coalesce(p_contacto, '')), observaciones = btrim(coalesce(p_obs, '')), updated_at = now()
    where id = p_id and (creado_por = v_uid or public.app_role() = 'admin') returning id into v_id;
    if v_id is null then raise exception 'Recurso no encontrado'; end if;
  end if;
  return v_id;
end $$;


create function public.recurso_comentarios_listar(p_id bigint)
returns table (id bigint, autor text, texto text, creado_en timestamptz, eliminable boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := public._recurso_actor(); v_admin boolean := public.app_role() = 'admin';
begin
  return query
    select k.id,
      p.name || ' (' || case p.role when 'admin' then 'Administrador' when 'regional' then 'Regional' when 'distrital' then 'Distrital'
        when 'areal' then 'Areal' when 'escolar' then 'Escolar' when 'eav' then 'Escuela de Verano' when 'eoe' then 'Equipo de Orientación' else p.role end || ')',
      k.texto, k.created_at, (v_admin or k.usuario_id = v_uid)
    from public.recurso_comentarios k join public.profiles p on p.id = k.usuario_id
    where k.recurso_id = p_id order by k.created_at, k.id;
end $$;

create function public.recurso_comentar(p_id bigint, p_texto text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._recurso_actor(); v_id bigint;
begin
  if length(btrim(coalesce(p_texto, ''))) not between 1 and 1000 then raise exception 'Escribí un comentario de hasta 1000 caracteres'; end if;
  if not exists (select 1 from public.recursos where id = p_id) then raise exception 'Recurso no encontrado'; end if;
  if (select count(*) from public.recurso_comentarios where usuario_id = v_uid and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Alcanzaste el límite diario de comentarios';
  end if;
  insert into public.recurso_comentarios (recurso_id, usuario_id, texto) values (p_id, v_uid, btrim(p_texto)) returning id into v_id;
  return v_id;
end $$;

create function public.recurso_comentario_eliminar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._recurso_actor();
begin
  delete from public.recurso_comentarios where id = p_id and (usuario_id = v_uid or public.app_role() = 'admin');
  if not found then raise exception 'Comentario no encontrado'; end if;
end $$;

revoke all on function public.recursos_listar(), public.recurso_guardar(bigint, text, bigint, text, double precision, double precision, text, text, text, text),
  public.recurso_comentarios_listar(bigint), public.recurso_comentar(bigint, text), public.recurso_comentario_eliminar(bigint) from public, anon;
grant execute on function public.recursos_listar(), public.recurso_guardar(bigint, text, bigint, text, double precision, double precision, text, text, text, text),
  public.recurso_comentarios_listar(bigint), public.recurso_comentar(bigint, text), public.recurso_comentario_eliminar(bigint) to authenticated;
