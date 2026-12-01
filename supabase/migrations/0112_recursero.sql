-- Recursero: recursos del territorio cargados por todos los roles, con valoración (1 a 5) y reportes de inválido.
create table public.recurso_categorias (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  orden integer not null
);
insert into public.recurso_categorias (nombre, orden)
select n, o from unnest(array[
  'Servicio Local', 'Hogar de Tránsito', 'Hogar', 'Centro de Evacuados', 'Delegación Municipal', 'Salud', 'Centro de Referencia', 'Envión',
  'Centro Socioeducativo', 'Desarrollo Social', 'Cultura', 'Biblioteca', 'Comisaria de la Mujer', 'Comisaria', 'Iglesia', 'Comedor',
  'Merendero', 'Deportes', 'Recreación y Esparcimiento', 'Sociedad de Fomento / Club', 'Organismos Provinciales', 'Organismos Nacionales',
  'Lugar Histórico', 'Dependencia Educativa', 'Otro'
]) with ordinality as t(n, o);

create table public.recursos (
  id bigint generated always as identity primary key,
  nombre text not null check (length(btrim(nombre)) between 3 and 150),
  categoria_id bigint not null references public.recurso_categorias(id),
  direccion text not null check (length(btrim(direccion)) between 3 and 250),
  latitud double precision not null check (latitud between -90 and 90),
  longitud double precision not null check (longitud between -180 and 180),
  telefono text not null default '' check (length(telefono) <= 40),
  email text not null default '' check (length(email) <= 200),
  contacto text not null default '' check (length(contacto) <= 150),
  creado_por uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index recursos_creado_por_idx on public.recursos (creado_por, created_at);

create table public.recurso_valoraciones (
  recurso_id bigint not null references public.recursos(id) on delete cascade,
  usuario_id uuid not null references public.profiles(id) on delete cascade,
  estrellas smallint not null check (estrellas between 1 and 5),
  primary key (recurso_id, usuario_id)
);
-- Cada reporte de inválido suma karma negativo; con 10 reportes el recurso se elimina.
create table public.recurso_reportes (
  recurso_id bigint not null references public.recursos(id) on delete cascade,
  usuario_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (recurso_id, usuario_id)
);

alter table public.recurso_categorias enable row level security;
alter table public.recursos enable row level security;
alter table public.recurso_valoraciones enable row level security;
alter table public.recurso_reportes enable row level security;
revoke all on public.recurso_categorias, public.recursos, public.recurso_valoraciones, public.recurso_reportes from public, anon, authenticated;

create function public._recurso_actor() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is null or public.real_role() is null then raise exception 'Sin permiso'; end if;
  return public.eff_uid();
end $$;

create function public.recurso_categorias_listar() returns table (id bigint, nombre text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._recurso_actor();
  return query select c.id, c.nombre from public.recurso_categorias c order by c.orden;
end $$;

create function public.recursos_listar()
returns table (
  id bigint, nombre text, categoria_id bigint, categoria text, direccion text, latitud double precision, longitud double precision,
  telefono text, email text, contacto text, cargado_por text, cargado_en timestamptz, promedio numeric, valoraciones bigint,
  mi_valoracion smallint, reportes bigint, reportado boolean, editable boolean
)
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := public._recurso_actor(); v_admin boolean := public.app_role() = 'admin';
begin
  return query
    select r.id, r.nombre, r.categoria_id, c.nombre, r.direccion, r.latitud, r.longitud, r.telefono, r.email, r.contacto,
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
  p_telefono text, p_email text, p_contacto text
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
  if length(coalesce(p_contacto, '')) > 150 then raise exception 'La persona de contacto es demasiado larga'; end if;
  if v_email <> '' and (length(v_email) > 200 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    raise exception 'El correo no es válido';
  end if;
  if p_id is null then
    if (select count(*) from public.recursos where creado_por = v_uid and created_at > now() - interval '1 day') >= 30 then
      raise exception 'Alcanzaste el límite diario de recursos cargados';
    end if;
    insert into public.recursos (nombre, categoria_id, direccion, latitud, longitud, telefono, email, contacto, creado_por)
    values (btrim(p_nombre), p_categoria, btrim(p_direccion), p_lat, p_lng, btrim(coalesce(p_telefono, '')), v_email, btrim(coalesce(p_contacto, '')), v_uid)
    returning id into v_id;
  else
    update public.recursos set nombre = btrim(p_nombre), categoria_id = p_categoria, direccion = btrim(p_direccion), latitud = p_lat, longitud = p_lng,
      telefono = btrim(coalesce(p_telefono, '')), email = v_email, contacto = btrim(coalesce(p_contacto, '')), updated_at = now()
    where id = p_id and (creado_por = v_uid or public.app_role() = 'admin') returning id into v_id;
    if v_id is null then raise exception 'Recurso no encontrado'; end if;
  end if;
  return v_id;
end $$;

create function public.recurso_eliminar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._recurso_actor();
begin
  delete from public.recursos where id = p_id and (creado_por = v_uid or public.app_role() = 'admin');
  if not found then raise exception 'Recurso no encontrado'; end if;
end $$;

create function public.recurso_valorar(p_id bigint, p_estrellas integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._recurso_actor();
begin
  if p_estrellas is null or p_estrellas not between 1 and 5 then raise exception 'La valoración va de 1 a 5 estrellas'; end if;
  if not exists (select 1 from public.recursos where id = p_id) then raise exception 'Recurso no encontrado'; end if;
  insert into public.recurso_valoraciones (recurso_id, usuario_id, estrellas) values (p_id, v_uid, p_estrellas)
  on conflict (recurso_id, usuario_id) do update set estrellas = excluded.estrellas;
end $$;

-- Devuelve true si el reporte provocó la eliminación del recurso.
create function public.recurso_reportar(p_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._recurso_actor();
begin
  if not exists (select 1 from public.recursos where id = p_id) then raise exception 'Recurso no encontrado'; end if;
  insert into public.recurso_reportes (recurso_id, usuario_id) values (p_id, v_uid) on conflict do nothing;
  if (select count(*) from public.recurso_reportes where recurso_id = p_id) >= 10 then
    delete from public.recursos where id = p_id;
    return true;
  end if;
  return false;
end $$;

create function public.recurso_quitar_reporte(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.recurso_reportes where recurso_id = p_id and usuario_id = public._recurso_actor();
end $$;

revoke all on function public._recurso_actor() from public, anon, authenticated;
revoke all on function public.recurso_categorias_listar(), public.recursos_listar(),
  public.recurso_guardar(bigint, text, bigint, text, double precision, double precision, text, text, text),
  public.recurso_eliminar(bigint), public.recurso_valorar(bigint, integer), public.recurso_reportar(bigint), public.recurso_quitar_reporte(bigint)
  from public, anon;
grant execute on function public.recurso_categorias_listar(), public.recursos_listar(),
  public.recurso_guardar(bigint, text, bigint, text, double precision, double precision, text, text, text),
  public.recurso_eliminar(bigint), public.recurso_valorar(bigint, integer), public.recurso_reportar(bigint), public.recurso_quitar_reporte(bigint)
  to authenticated;

-- El mapa de escuelas pasa a estar disponible para todos los roles (también escuela de verano)
create or replace function public.mapa_escolar_escuelas()
returns table (
  id bigint, clave text, nombre text, tipo text, numero integer, nivel text,
  modalidad text, localidad text, calle text, nu_calle integer, te text,
  latitud double precision, longitud double precision
)
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(public.app_role(), '') not in ('admin', 'regional', 'distrital', 'areal', 'escolar', 'eoe', 'eav')
    or coalesce(public.real_role(), '') not in ('admin', 'regional', 'distrital', 'areal', 'escolar', 'eoe', 'eav') then
    raise exception 'Sin permiso';
  end if;
  return query
    select e.id, e.clave, e.nombre, e.tipo, e.numero, e.nivel, e.modalidad,
      e.localidad, e.calle, e.nu_calle, e.te, e.latitud, e.longitud
    from public.escuelas e
    where e.localidad in ('González Catán', '20 de Junio', 'Virrey del Pino');
end $$;
