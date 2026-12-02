-- Supervisión distrital de las agendas de directivos y EOE: listado de escuelas con carga del mes y eventos de una escuela.
create function public.distrital_agenda_escuelas(
  p_ambito text, p_mes date, p_busqueda text default '', p_nivel text default '', p_estado text default '',
  p_lim integer default 15, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_ini date; v_fin date; v_habiles int; v_busq text := replace(replace(replace(trim(coalesce(p_busqueda, '')), '\', '\\'), '%', '\%'), '_', '\_'); res jsonb;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if p_ambito not in ('directivo', 'eoe') then raise exception 'Ámbito inválido'; end if;
  if p_mes is null then raise exception 'Elegí el mes'; end if;
  if p_estado not in ('', 'con', 'sin') then raise exception 'Estado inválido'; end if;
  if p_lim is null or p_lim < 1 or p_lim > 100 or p_offset is null or p_offset < 0 then raise exception 'Paginación inválida'; end if;
  v_ini := date_trunc('month', p_mes)::date;
  v_fin := (v_ini + interval '1 month - 1 day')::date;
  select count(*) into v_habiles from generate_series(v_ini, v_fin, interval '1 day') d
  where extract(isodow from d) < 6 and not exists (select 1 from public.feriados f where f.fecha = d::date);

  with esc as (
    select distinct on (e.cue) e.cue, e.clave, e.nombre, e.nivel from public.escuelas e
    where nullif(btrim(e.cue), '') is not null order by e.cue, e.clave
  ), carga as (
    select a.cue, count(*) eventos,
      count(distinct a.fecha) filter (where extract(isodow from a.fecha) < 6 and not exists (select 1 from public.feriados f where f.fecha = a.fecha)) dias
    from public.agenda_eventos a where a.ambito = p_ambito and a.fecha between v_ini and v_fin group by a.cue
  ), filtradas as (
    select esc.cue, esc.clave, coalesce(esc.nombre, '') nombre, coalesce(esc.nivel, '') nivel, coalesce(c.eventos, 0) eventos, coalesce(c.dias, 0) dias
    from esc left join carga c on c.cue = esc.cue
    where (coalesce(p_nivel, '') = '' or esc.nivel = p_nivel)
      and (p_estado = '' or (p_estado = 'con') = (coalesce(c.eventos, 0) > 0))
      and (v_busq = '' or concat_ws(' ', esc.cue, esc.clave, esc.nombre) ilike '%' || v_busq || '%')
  ), pagina as (
    select * from filtradas order by clave, cue limit p_lim offset p_offset
  )
  select jsonb_build_object('total', (select count(*) from filtradas), 'habiles', v_habiles,
    'niveles', coalesce((select jsonb_agg(distinct x.nivel order by x.nivel) from esc x where x.nivel is not null and btrim(x.nivel) <> ''), '[]'::jsonb),
    'filas', coalesce((select jsonb_agg(to_jsonb(pagina) order by clave, cue) from pagina), '[]'::jsonb)) into res;
  return res;
end $$;

create function public.distrital_agenda_eventos(p_ambito text, p_cue text, p_desde date, p_hasta date)
returns table (
  id bigint, fecha date, hora time, hora_fin time, lugar text, participantes text, tipo_id bigint, tipo text,
  condicion text, observaciones text, cue text, clave text, escuela text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if p_ambito not in ('directivo', 'eoe') then raise exception 'Ámbito inválido'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then raise exception 'Rango de fechas inválido'; end if;
  return query
    select a.id, a.fecha, a.hora, a.hora_fin, a.lugar, a.participantes, a.tipo_id, t.nombre, a.condicion, a.observaciones,
      a.cue, coalesce(e.clave, ''), coalesce(e.nombre, '')
    from public.agenda_eventos a
    join public.agenda_tipos t on t.id = a.tipo_id
    left join lateral (select x.clave, x.nombre from public.escuelas x where x.cue = a.cue order by x.clave limit 1) e on true
    where a.ambito = p_ambito and a.cue = p_cue and a.fecha between p_desde and p_hasta
    order by a.fecha, a.hora, a.id;
end $$;

revoke all on function public.distrital_agenda_escuelas(text, date, text, text, text, integer, integer), public.distrital_agenda_eventos(text, text, date, date) from public, anon;
grant execute on function public.distrital_agenda_escuelas(text, date, text, text, text, integer, integer), public.distrital_agenda_eventos(text, text, date, date) to authenticated;
