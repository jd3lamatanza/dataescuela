-- Indicadores del home del rol areal: carga de labores y de agenda (últimos 30 días hábiles L-V), salidas por visar y contingencias de hoy.
create function public.home_indicadores_areal() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := public.eff_uid();
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_ini date;
  habiles int; labores int; agenda int; salidas int; conting int;
begin
  if public.app_role() is distinct from 'areal' then raise exception 'Sin permiso'; end if;
  v_ini := v_hoy - 29;
  select count(*) into habiles from generate_series(v_ini, v_hoy, interval '1 day') d where extract(isodow from d) < 6;
  select count(distinct l.fecha) into labores from public.labores l
  where l.fecha between v_ini and v_hoy and extract(isodow from l.fecha) < 6
    and (l.user_id = v_uid or exists (select 1 from public.labor_inspectores li where li.labor_id = l.id and li.user_id = v_uid));
  select count(distinct ev.fecha) into agenda from public.eventos ev
  join public.evento_tipos t on t.id = ev.tipo_id
  where ev.user_id = v_uid and t.nombre = 'Agenda Anticipada' and t.rol = 'areal'
    and ev.fecha between v_ini and v_hoy and extract(isodow from ev.fecha) < 6;
  select count(*) into salidas from public.salidas s
  join public.salida_estados st on st.id = s.estado_id
  where s.visado_at is null and st.nombre <> 'Rechazada' and s.clave = any (public.claves_asignadas());
  select count(distinct c.cue) into conting from public.contingencias c
  where c.fecha = v_hoy and exists (select 1 from public.escuelas e where e.cue = c.cue and e.clave = any (public.claves_asignadas()));
  return jsonb_build_object('habiles', habiles, 'labores', labores, 'agenda', agenda, 'salidas', salidas, 'contingencias', conting);
end $$;
revoke all on function public.home_indicadores_areal() from public, anon;
grant execute on function public.home_indicadores_areal() to authenticated;
