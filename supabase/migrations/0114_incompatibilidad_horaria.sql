-- Declaraciones juradas identificadas por CUIL y almacenadas en Drive.
create table public.declaraciones_incompatibilidad (
  cuil text primary key check (cuil ~ '^[0-9]{11}$'),
  drive_file_id text not null,
  bytes bigint not null check (bytes > 0 and bytes <= 20971520),
  cargado_por uuid not null references public.profiles(id),
  cargado_en timestamptz not null default now()
);
alter table public.declaraciones_incompatibilidad enable row level security;
revoke all on public.declaraciones_incompatibilidad from public, anon, authenticated;

create function public._incompatibilidad_puede_cargar(p_cuil text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.real_role() = public.app_role()
    and public.app_role() in ('escolar', 'eoe')
    and p_cuil ~ '^[0-9]{11}$'
    and exists (
      select 1 from public.escuelas e
      where e.cue = public.app_cue()
        and (
          (public.app_role() = 'escolar' and exists (
            select 1 from public.equipo_directivo d where d.escuela_id = e.id and d.activo and d.cuil = p_cuil
          ))
          or (public.app_role() = 'eoe' and exists (
            select 1 from public.equipo_orientacion o where o.escuela_id = e.id and o.activo and o.cuil = p_cuil
          ))
        )
    )
$$;

create function public.declaracion_incompatibilidad_mias()
returns table (cuil text, nombre text, tiene_archivo boolean, puede_eliminar boolean, bytes bigint, cargado_en timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.real_role() is distinct from public.app_role() or public.app_role() not in ('escolar', 'eoe') then
    raise exception 'Sin permiso';
  end if;
  return query
    with miembros as (
      select d.cuil, d.apellido_nombre as nombre from public.equipo_directivo d
      join public.escuelas e on e.id = d.escuela_id
      where public.app_role() = 'escolar' and e.cue = public.app_cue() and d.activo
      union
      select o.cuil, o.apellido_nombre from public.equipo_orientacion o
      join public.escuelas e on e.id = o.escuela_id
      where public.app_role() = 'eoe' and e.cue = public.app_cue() and o.activo
    )
    select distinct on (m.cuil) m.cuil, m.nombre, d.cuil is not null,
      d.cargado_por = public.eff_uid(), d.bytes, d.cargado_en
    from miembros m
    left join public.declaraciones_incompatibilidad d on d.cuil = m.cuil
    where m.cuil ~ '^[0-9]{11}$'
    order by m.cuil, m.nombre;
end $$;

create function public.declaraciones_incompatibilidad_escuela(p_escuela bigint)
returns table (cuil text, nombre text, bytes bigint, cargado_en timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() not in ('areal', 'distrital') or not public.can_see_escuela(p_escuela) then
    raise exception 'Sin permiso';
  end if;
  return query
    with miembros as (
      select d.cuil, d.apellido_nombre as nombre from public.equipo_directivo d
      where d.escuela_id = p_escuela and d.activo
      union
      select o.cuil, o.apellido_nombre from public.equipo_orientacion o
      where o.escuela_id = p_escuela and o.activo
    )
    select distinct on (m.cuil) m.cuil, m.nombre, d.bytes, d.cargado_en
    from miembros m
    join public.declaraciones_incompatibilidad d on d.cuil = m.cuil
    where m.cuil ~ '^[0-9]{11}$'
    order by m.cuil, m.nombre;
end $$;

create function public.declaracion_incompatibilidad_archivo(p_cuil text, p_escuela bigint default null)
returns text
language plpgsql stable security definer set search_path = public as $$
declare v_file text;
begin
  if p_cuil !~ '^[0-9]{11}$' then raise exception 'CUIL inválido'; end if;
  if p_escuela is not null then
    if public.app_role() not in ('areal', 'distrital') or not public.can_see_escuela(p_escuela)
      or not exists (
        select 1 from public.equipo_directivo d where d.escuela_id = p_escuela and d.activo and d.cuil = p_cuil
        union all
        select 1 from public.equipo_orientacion o where o.escuela_id = p_escuela and o.activo and o.cuil = p_cuil
      ) then raise exception 'Sin permiso'; end if;
  elsif not public._incompatibilidad_puede_cargar(p_cuil) then
    raise exception 'Sin permiso';
  end if;
  select drive_file_id into v_file from public.declaraciones_incompatibilidad where cuil = p_cuil;
  if v_file is null then raise exception 'Declaración no encontrada'; end if;
  return v_file;
end $$;

create function public.declaracion_incompatibilidad_registrar(p_cuil text, p_file_id text, p_bytes bigint, p_actor uuid)
returns text
language plpgsql security definer set search_path = public as $$
declare v_anterior text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Sin permiso'; end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = p_actor and p.active and p.role in ('escolar', 'eoe')
      and exists (
        select 1 from public.escuelas e
        where e.cue = p.cue and (
          (p.role = 'escolar' and exists (
            select 1 from public.equipo_directivo d where d.escuela_id = e.id and d.activo and d.cuil = p_cuil
          ))
          or (p.role = 'eoe' and exists (
            select 1 from public.equipo_orientacion o where o.escuela_id = e.id and o.activo and o.cuil = p_cuil
          ))
        )
      )
  ) then raise exception 'Sin permiso'; end if;
  if p_file_id !~ '^[A-Za-z0-9_-]{10,100}$' or p_bytes is null or p_bytes <= 0 or p_bytes > 20971520 then
    raise exception 'Archivo inválido';
  end if;
  select drive_file_id into v_anterior from public.declaraciones_incompatibilidad where cuil = p_cuil for update;
  if exists (select 1 from public.declaraciones_incompatibilidad where cuil = p_cuil and cargado_por <> p_actor) then
    raise exception 'Solo la cuenta que cargó la declaración puede reemplazarla';
  end if;
  insert into public.declaraciones_incompatibilidad (cuil, drive_file_id, bytes, cargado_por)
  values (p_cuil, p_file_id, p_bytes, p_actor)
  on conflict (cuil) do update set drive_file_id = excluded.drive_file_id, bytes = excluded.bytes, cargado_en = now();
  return v_anterior;
end $$;

create function public.declaracion_incompatibilidad_eliminar(p_cuil text, p_actor uuid)
returns text
language plpgsql security definer set search_path = public as $$
declare v_file text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Sin permiso'; end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = p_actor and p.active and p.role in ('escolar', 'eoe')
      and exists (
        select 1 from public.escuelas e
        where e.cue = p.cue and (
          (p.role = 'escolar' and exists (
            select 1 from public.equipo_directivo d where d.escuela_id = e.id and d.activo and d.cuil = p_cuil
          ))
          or (p.role = 'eoe' and exists (
            select 1 from public.equipo_orientacion o where o.escuela_id = e.id and o.activo and o.cuil = p_cuil
          ))
        )
      )
  ) then raise exception 'Sin permiso'; end if;
  delete from public.declaraciones_incompatibilidad
    where cuil = p_cuil and cargado_por = p_actor
    returning drive_file_id into v_file;
  if v_file is null then raise exception 'Solo la cuenta que cargó la declaración puede eliminarla'; end if;
  return v_file;
end $$;

revoke all on function public._incompatibilidad_puede_cargar(text),
  public.declaracion_incompatibilidad_mias(), public.declaraciones_incompatibilidad_escuela(bigint),
  public.declaracion_incompatibilidad_archivo(text, bigint),
  public.declaracion_incompatibilidad_registrar(text, text, bigint, uuid),
  public.declaracion_incompatibilidad_eliminar(text, uuid) from public, anon, authenticated;
grant execute on function public.declaracion_incompatibilidad_mias(),
  public.declaraciones_incompatibilidad_escuela(bigint),
  public.declaracion_incompatibilidad_archivo(text, bigint) to authenticated;
grant execute on function public.declaracion_incompatibilidad_registrar(text, text, bigint, uuid),
  public.declaracion_incompatibilidad_eliminar(text, uuid) to service_role;
