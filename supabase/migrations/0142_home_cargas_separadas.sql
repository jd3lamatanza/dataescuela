create or replace function public.home_indicadores_distrital() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  resultado jsonb;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;

  with dias as (
    select d::date as fecha
    from generate_series(hoy - 29, hoy, interval '1 day') d
    where extract(isodow from d) < 6
      and not exists (select 1 from public.feriados f where f.fecha = d::date)
  ), inspectores as (
    select distinct p.id
    from public.inspectores i
    join public.profiles p on p.id = i.user_id
    where i.activo and p.active and p.role = 'areal'
  ), carga_labores as (
    select l.user_id, l.fecha from public.labores l join dias d on d.fecha = l.fecha
    union
    select li.user_id, l.fecha from public.labor_inspectores li
    join public.labores l on l.id = li.labor_id
    join dias d on d.fecha = l.fecha
  ), totales as (
    select i.id,
      (select count(distinct l.fecha) from carga_labores l where l.user_id = i.id) as labores,
      (select count(distinct e.fecha) from public.eventos e
        join public.evento_tipos t on t.id = e.tipo_id
        join dias d on d.fecha = e.fecha
        where e.user_id = i.id and t.nombre = 'Agenda Anticipada' and t.rol = 'areal') as agenda
    from inspectores i
  ), habiles as (
    select count(*) as cantidad from dias
  )
  select jsonb_build_object(
    'labores_pendientes', (select count(*) from public.labores where estado = 'Pendiente'),
    'salidas_pendientes', (select count(*) from public.salidas s
      join public.salida_estados e on e.id = s.estado_id where e.nombre = 'Pendiente'),
    'disposiciones_pendientes', (select count(*) from public.disposiciones where estado in ('Pendiente', 'En proceso')),
    'inspectores_baja_carga', (select count(*) from totales t cross join habiles h
      where (case when h.cantidad > 0 then round(t.labores * 100.0 / h.cantidad) else 0 end) < 50
        and (case when h.cantidad > 0 then round(t.agenda * 100.0 / h.cantidad) else 0 end) < 50),
    'inspectores_baja_labores', (select count(*) from totales t cross join habiles h
      where (case when h.cantidad > 0 then round(t.labores * 100.0 / h.cantidad) else 0 end) < 50),
    'inspectores_baja_agenda', (select count(*) from totales t cross join habiles h
      where (case when h.cantidad > 0 then round(t.agenda * 100.0 / h.cantidad) else 0 end) < 50),
    'habiles', (select cantidad from habiles)
  ) into resultado;
  return resultado;
end $$;
