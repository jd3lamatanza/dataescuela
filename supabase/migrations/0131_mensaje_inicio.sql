-- Mensaje de inicio: un mensaje independiente por rol destinatario, visible en el Home mientras esté vigente.
create table public.mensajes_inicio (
  rol text primary key check (rol in ('escolar', 'areal', 'eoe')),
  titulo text not null check (length(btrim(titulo)) between 1 and 200),
  cuerpo text not null check (length(btrim(cuerpo)) > 0),
  fecha_inicio date not null,
  fecha_fin date not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (fecha_fin >= fecha_inicio)
);

alter table public.mensajes_inicio enable row level security;
revoke all on public.mensajes_inicio from public, anon, authenticated;

-- Configuración completa de los tres roles, solo para el distrito.
create function public.mensajes_inicio_listar() returns setof public.mensajes_inicio
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.tiene_permiso_avanzado(), false) then raise exception 'Sin permiso'; end if;
  return query select * from public.mensajes_inicio order by rol;
end $$;

create function public.mensaje_inicio_guardar(p_rol text, p_titulo text, p_cuerpo text, p_inicio date, p_fin date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.tiene_permiso_avanzado(), false) then raise exception 'Sin permiso'; end if;
  if p_rol is null or p_rol not in ('escolar', 'areal', 'eoe') then raise exception 'Rol inválido'; end if;
  if length(btrim(coalesce(p_titulo, ''))) not between 1 and 200 then raise exception 'Completá el título (hasta 200 caracteres)'; end if;
  if length(btrim(coalesce(p_cuerpo, ''))) = 0 then raise exception 'Completá el mensaje'; end if;
  if p_inicio is null or p_fin is null then raise exception 'Completá las fechas de inicio y finalización'; end if;
  if p_fin < p_inicio then raise exception 'La fecha de finalización no puede ser anterior a la de inicio'; end if;
  insert into public.mensajes_inicio (rol, titulo, cuerpo, fecha_inicio, fecha_fin, updated_by, updated_at)
  values (p_rol, btrim(p_titulo), p_cuerpo, p_inicio, p_fin, public.eff_uid(), now())
  on conflict (rol) do update set titulo = excluded.titulo, cuerpo = excluded.cuerpo, fecha_inicio = excluded.fecha_inicio,
    fecha_fin = excluded.fecha_fin, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end $$;

create function public.mensaje_inicio_eliminar(p_rol text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.tiene_permiso_avanzado(), false) then raise exception 'Sin permiso'; end if;
  delete from public.mensajes_inicio where rol = p_rol;
end $$;

-- Mensaje vigente hoy para el rol del usuario (o del usuario simulado).
create function public.mensaje_inicio_vigente() returns table (titulo text, cuerpo text)
language sql stable security definer set search_path = public as $$
  select m.titulo, m.cuerpo from public.mensajes_inicio m
  where m.rol = public.app_role()
    and (now() at time zone 'America/Argentina/Buenos_Aires')::date between m.fecha_inicio and m.fecha_fin
$$;

revoke all on function public.mensajes_inicio_listar(),
  public.mensaje_inicio_guardar(text, text, text, date, date), public.mensaje_inicio_eliminar(text),
  public.mensaje_inicio_vigente() from public, anon;
grant execute on function public.mensajes_inicio_listar(), public.mensaje_inicio_guardar(text, text, text, date, date),
  public.mensaje_inicio_eliminar(text), public.mensaje_inicio_vigente() to authenticated;
