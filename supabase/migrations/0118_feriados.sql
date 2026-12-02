create table public.feriados (
  id bigint generated always as identity primary key,
  fecha date not null,
  nombre text not null check (length(btrim(nombre)) between 3 and 150),
  tipo text not null check (tipo in ('feriado', 'asueto')),
  origen text not null default 'manual' check (origen in ('api', 'manual')),
  tipo_api text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index feriados_fecha_nombre_idx on public.feriados (fecha, lower(btrim(nombre)));
create index feriados_fecha_idx on public.feriados (fecha);

alter table public.feriados enable row level security;
revoke all on public.feriados from public, anon, authenticated;
grant select on public.feriados to authenticated;
create policy feriados_sel on public.feriados for select to authenticated using (true);

-- Reemplaza los feriados de origen API de un año por los recibidos; no toca los cargados manualmente.
create function public.feriados_importar(p_anio integer, p_filas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f jsonb; v_fecha date; v_nombre text; v_tipo_api text; n integer := 0; borrados integer;
  v_claves text[] := '{}';
begin
  if not coalesce(public.tiene_permiso_avanzado(), false) then raise exception 'Sin permiso'; end if;
  if p_anio is null or p_anio not between 2000 and 2100 then raise exception 'Año inválido'; end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 or jsonb_array_length(p_filas) > 100 then
    raise exception 'La respuesta de la API no es válida';
  end if;
  for f in select * from jsonb_array_elements(p_filas) loop
    v_fecha := (f->>'fecha')::date;
    v_nombre := btrim(f->>'nombre');
    v_tipo_api := nullif(btrim(coalesce(f->>'tipo', '')), '');
    if extract(year from v_fecha) <> p_anio then raise exception 'Fecha fuera del año %', p_anio; end if;
    if length(v_nombre) not between 3 and 150 then raise exception 'Nombre inválido'; end if;
    v_claves := v_claves || (v_fecha::text || '|' || lower(v_nombre));
    insert into public.feriados (fecha, nombre, tipo, origen, tipo_api, created_by)
    values (v_fecha, v_nombre, case when v_tipo_api in ('puente', 'nolaborable') then 'asueto' else 'feriado' end, 'api', v_tipo_api, public.eff_uid())
    on conflict (fecha, lower(btrim(nombre))) do update set tipo_api = excluded.tipo_api
      where public.feriados.origen = 'api';
    n := n + 1;
  end loop;
  delete from public.feriados where origen = 'api' and extract(year from fecha) = p_anio
    and (fecha::text || '|' || lower(btrim(nombre))) <> all (v_claves);
  get diagnostics borrados = row_count;
  return jsonb_build_object('importados', n, 'eliminados', borrados);
end $$;

create function public.feriado_guardar(p_id bigint, p_fecha date, p_nombre text, p_tipo text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not coalesce(public.tiene_permiso_avanzado(), false) then raise exception 'Sin permiso'; end if;
  if p_fecha is null then raise exception 'Elegí la fecha'; end if;
  if length(btrim(coalesce(p_nombre, ''))) not between 3 and 150 then raise exception 'Completá el nombre (3 a 150 caracteres)'; end if;
  if p_tipo not in ('feriado', 'asueto') then raise exception 'Elegí si es feriado o asueto'; end if;
  if p_id is null then
    insert into public.feriados (fecha, nombre, tipo, origen, created_by) values (p_fecha, btrim(p_nombre), p_tipo, 'manual', public.eff_uid())
    returning id into v_id;
  else
    update public.feriados set fecha = p_fecha, nombre = btrim(p_nombre), tipo = p_tipo, origen = 'manual', tipo_api = null
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Feriado inexistente'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'Ya existe un feriado con ese nombre en esa fecha';
end $$;

create function public.feriado_eliminar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.tiene_permiso_avanzado(), false) then raise exception 'Sin permiso'; end if;
  delete from public.feriados where id = p_id;
  if not found then raise exception 'Feriado inexistente'; end if;
end $$;

revoke all on function public.feriados_importar(integer, jsonb), public.feriado_guardar(bigint, date, text, text), public.feriado_eliminar(bigint) from public, anon;
grant execute on function public.feriados_importar(integer, jsonb), public.feriado_guardar(bigint, date, text, text), public.feriado_eliminar(bigint) to authenticated;
