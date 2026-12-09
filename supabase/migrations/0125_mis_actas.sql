-- El contenido y las instantáneas de cada acta se guardarán en Drive;
-- esta tabla conserva únicamente los datos necesarios para el listado.
create table public.actas_areales (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.profiles(id),
  titulo text not null check (length(btrim(titulo)) between 1 and 200),
  drive_file_id text not null unique check (length(drive_file_id) between 10 and 100),
  eliminando boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index actas_areales_usuario_fecha on public.actas_areales(usuario_id, updated_at desc, id);
alter table public.actas_areales enable row level security;
revoke all on public.actas_areales from public, anon, authenticated;
grant select on public.actas_areales to authenticated;
grant all on public.actas_areales to service_role;
create policy actas_areales_lectura on public.actas_areales for select to authenticated
  using (public.app_role() = 'areal' and public.real_role() in ('areal', 'distrital') and usuario_id = public.eff_uid());

create function public.actas_listar(
  p_busqueda text default '', p_desde date default null, p_hasta date default null,
  p_orden text default 'recientes', p_lim integer default 15, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare resultado jsonb;
begin
  if public.app_role() is distinct from 'areal' or coalesce(public.real_role() in ('areal', 'distrital'), false) = false then
    raise exception 'Sin permiso';
  end if;
  if p_lim is null or p_lim not between 1 and 100 or p_offset is null or p_offset < 0
    or p_orden is null or p_orden not in ('recientes', 'antiguas', 'titulo')
    or (p_desde is not null and p_hasta is not null and p_desde > p_hasta) then
    raise exception 'Filtros inválidos';
  end if;
  with filtradas as (
    select id, titulo, created_at, updated_at, eliminando
    from public.actas_areales
    where usuario_id = public.eff_uid()
      and (coalesce(btrim(p_busqueda), '') = '' or titulo ilike '%' || replace(replace(replace(btrim(p_busqueda), '\', '\\'), '%', '\%'), '_', '\_') || '%')
      and (p_desde is null or (updated_at at time zone 'America/Argentina/Buenos_Aires')::date >= p_desde)
      and (p_hasta is null or (updated_at at time zone 'America/Argentina/Buenos_Aires')::date <= p_hasta)
  ), ordenadas as (
    select *, row_number() over (order by
      case when p_orden = 'recientes' then updated_at end desc,
      case when p_orden = 'antiguas' then updated_at end asc,
      case when p_orden = 'titulo' then lower(titulo) end asc, id asc) posicion from filtradas
  ), pagina as (select * from ordenadas order by posicion limit p_lim offset p_offset)
  select jsonb_build_object('total', (select count(*) from filtradas),
    'filas', coalesce((select jsonb_agg(to_jsonb(pagina) - 'posicion' order by posicion) from pagina), '[]'::jsonb)) into resultado;
  return resultado;
end $$;
revoke all on function public.actas_listar(text,date,date,text,integer,integer) from public, anon;
grant execute on function public.actas_listar(text,date,date,text,integer,integer) to authenticated;

create table public.actas_plantillas (
  usuario_id uuid primary key references public.profiles(id),
  encabezado text not null check (length(btrim(encabezado)) between 1 and 10000),
  cierre text not null check (length(btrim(cierre)) between 1 and 10000),
  updated_at timestamptz not null default now()
);
alter table public.actas_plantillas enable row level security;
revoke all on public.actas_plantillas from public, anon, authenticated;
grant select, insert, update on public.actas_plantillas to authenticated;
grant all on public.actas_plantillas to service_role;
create policy actas_plantillas_lectura on public.actas_plantillas for select to authenticated
  using (public.app_role() = 'areal' and public.real_role() in ('areal', 'distrital') and usuario_id = public.eff_uid());
create policy actas_plantillas_insertar on public.actas_plantillas for insert to authenticated
  with check (public.app_role() = 'areal' and public.real_role() in ('areal', 'distrital') and usuario_id = public.eff_uid());
create policy actas_plantillas_actualizar on public.actas_plantillas for update to authenticated
  using (public.app_role() = 'areal' and public.real_role() in ('areal', 'distrital') and usuario_id = public.eff_uid())
  with check (public.app_role() = 'areal' and public.real_role() in ('areal', 'distrital') and usuario_id = public.eff_uid());

create table public.actas_configuracion (
  id boolean primary key default true check (id),
  membrete text not null default '' check (length(membrete) <= 4000),
  updated_at timestamptz not null default now()
);
alter table public.actas_configuracion enable row level security;
revoke all on public.actas_configuracion from public, anon, authenticated;
grant select, insert, update on public.actas_configuracion to authenticated;
grant all on public.actas_configuracion to service_role;
create policy actas_configuracion_lectura on public.actas_configuracion for select to authenticated
  using ((public.app_role() = 'areal' and public.real_role() in ('areal', 'distrital')) or public.tiene_permiso_avanzado());
create policy actas_configuracion_insertar on public.actas_configuracion for insert to authenticated
  with check (public.app_role() = 'distrital' and public.tiene_permiso_avanzado());
create policy actas_configuracion_actualizar on public.actas_configuracion for update to authenticated
  using (public.app_role() = 'distrital' and public.tiene_permiso_avanzado())
  with check (public.app_role() = 'distrital' and public.tiene_permiso_avanzado());

create table public.actas_carpetas (
  usuario_id uuid primary key references public.profiles(id),
  drive_folder_id text unique,
  reserva uuid,
  reservada_hasta timestamptz
);
alter table public.actas_carpetas enable row level security;
revoke all on public.actas_carpetas from public, anon, authenticated;
grant all on public.actas_carpetas to service_role;

create function public.actas_carpeta_reservar(p_usuario uuid, p_reserva uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare carpeta public.actas_carpetas;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Sin permiso'; end if;
  if p_usuario is null or p_reserva is null then raise exception 'Reserva inválida'; end if;
  insert into public.actas_carpetas(usuario_id) values (p_usuario) on conflict (usuario_id) do nothing;
  select * into carpeta from public.actas_carpetas where usuario_id = p_usuario for update;
  if carpeta.drive_folder_id is not null then return jsonb_build_object('estado', 'lista', 'id', carpeta.drive_folder_id); end if;
  if carpeta.reservada_hasta > now() then return jsonb_build_object('estado', 'ocupada'); end if;
  update public.actas_carpetas set reserva = p_reserva, reservada_hasta = now() + interval '2 minutes' where usuario_id = p_usuario;
  return jsonb_build_object('estado', 'reservada');
end $$;

create function public.actas_carpeta_confirmar(p_usuario uuid, p_reserva uuid, p_carpeta text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Sin permiso'; end if;
  if p_carpeta is null or p_carpeta !~ '^[A-Za-z0-9_-]{10,100}$' then raise exception 'Carpeta inválida'; end if;
  update public.actas_carpetas set drive_folder_id = p_carpeta, reserva = null, reservada_hasta = null
    where usuario_id = p_usuario and reserva = p_reserva and drive_folder_id is null;
  return found;
end $$;

create function public.actas_carpeta_liberar(p_usuario uuid, p_reserva uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Sin permiso'; end if;
  update public.actas_carpetas set reserva = null, reservada_hasta = null
    where usuario_id = p_usuario and reserva = p_reserva;
end $$;
revoke all on function public.actas_carpeta_reservar(uuid, uuid),
  public.actas_carpeta_confirmar(uuid, uuid, text), public.actas_carpeta_liberar(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.actas_carpeta_reservar(uuid, uuid),
  public.actas_carpeta_confirmar(uuid, uuid, text), public.actas_carpeta_liberar(uuid, uuid) to service_role;
