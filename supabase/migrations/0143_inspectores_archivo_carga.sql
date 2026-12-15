alter table public.inspectores add column archivado boolean not null default false;
alter table public.inspectores add constraint inspectores_archivado_inactivo check (not archivado or not activo);

create function public.inspector_archivar(p_id bigint, p_archivar boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_activo boolean;
begin
  if public.real_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if p_archivar is null then raise exception 'Acción inválida'; end if;
  select activo into v_activo from public.inspectores where id = p_id for update;
  if not found then raise exception 'Inspector inexistente'; end if;
  if p_archivar and v_activo then raise exception 'Solo se pueden archivar inspectores inactivos'; end if;
  update public.inspectores set archivado = p_archivar where id = p_id;
end $$;

create function public.inspectores_carga(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare resultado jsonb;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if p_desde is null or p_hasta is null or not isfinite(p_desde) or not isfinite(p_hasta)
    or p_hasta < p_desde or p_hasta - p_desde > 36525 then
    raise exception 'Rango de fechas inválido';
  end if;

  with dias as (
    select d::date as fecha from generate_series(p_desde, p_hasta, interval '1 day') d
    where extract(isodow from d) < 6
      and not exists (select 1 from public.feriados f where f.fecha = d::date)
  ), labores as (
    select l.id, l.fecha, l.user_id from public.labores l where l.fecha between p_desde and p_hasta
    union
    select l.id, l.fecha, li.user_id from public.labor_inspectores li
    join public.labores l on l.id = li.labor_id
    where l.fecha between p_desde and p_hasta
  ), eventos as (
    select e.id, e.fecha, e.user_id from public.eventos e
    join public.evento_tipos t on t.id = e.tipo_id
    where t.nombre = 'Agenda Anticipada' and t.rol = 'areal'
      and e.fecha between p_desde and p_hasta
  ), filas as (
    select i.id, i.user_id, coalesce(nullif(trim(i.nombre), ''), i.cuil) as nombre, i.activo,
      (select count(*) from labores l where l.user_id = i.user_id) as labores,
      (select count(distinct l.fecha) from labores l join dias d on d.fecha = l.fecha where l.user_id = i.user_id) as labores_dias,
      (select count(*) from eventos e where e.user_id = i.user_id) as agenda,
      (select count(distinct e.fecha) from eventos e join dias d on d.fecha = e.fecha where e.user_id = i.user_id) as agenda_dias
    from public.inspectores i where not i.archivado
  )
  select jsonb_build_object('habiles', (select count(*) from dias),
    'filas', coalesce((select jsonb_agg(to_jsonb(f) order by f.nombre, f.id) from filas f), '[]'::jsonb))
  into resultado;
  return resultado;
end $$;

revoke all on function public.inspector_archivar(bigint, boolean), public.inspectores_carga(date, date) from public, anon;
grant execute on function public.inspector_archivar(bigint, boolean), public.inspectores_carga(date, date) to authenticated;
