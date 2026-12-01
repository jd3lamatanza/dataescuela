-- Supervisión de la agenda directiva por parte de los inspectores (rol areal) de sus escuelas asignadas.
create policy agenda_tipos_areal on public.agenda_tipos for select to authenticated
  using (ambito = 'directivo' and public.app_role() = 'areal');

create function public.agenda_supervision(p_desde date, p_hasta date)
returns table (
  id bigint, fecha date, hora time, hora_fin time, lugar text, participantes text, tipo_id bigint, tipo text,
  condicion text, observaciones text, cue text, clave text, escuela text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'areal' then raise exception 'Sin permiso'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then raise exception 'Rango de fechas inválido'; end if;
  return query
    select a.id, a.fecha, a.hora, a.hora_fin, a.lugar, a.participantes, a.tipo_id, t.nombre, a.condicion, a.observaciones,
      a.cue, e.clave, e.nombre
    from public.agenda_eventos a
    join public.agenda_tipos t on t.id = a.tipo_id
    join lateral (
      select x.clave, x.nombre from public.escuelas x
      where x.cue = a.cue and x.clave = any (public.claves_asignadas())
      order by x.clave limit 1
    ) e on true
    where a.ambito = 'directivo' and a.fecha between p_desde and p_hasta
    order by a.fecha, a.hora, a.id;
end $$;

revoke all on function public.agenda_supervision(date, date) from public, anon;
grant execute on function public.agenda_supervision(date, date) to authenticated;
