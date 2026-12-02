-- Los feriados y asuetos no cuentan como días hábiles ni como días cargados en los indicadores del home.
create or replace function public.home_indicadores() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_rol text := public.app_role();
  v_ambito text := public.agenda_ambito();
  v_cue text := nullif(btrim(public.app_cue()), '');
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_ini date := date_trunc('month', (now() at time zone 'America/Argentina/Buenos_Aires'))::date;
  v_fin date;
  esc public.escuelas;
  habiles int; cargados int;
  ficha_total int := 11; ficha_ok int;
  dir_total int; dir_ok int; eoe_total int; eoe_ok int;
begin
  if v_rol not in ('escolar', 'eoe') or v_cue is null then raise exception 'Sin permiso'; end if;
  v_fin := (v_ini + interval '1 month - 1 day')::date;
  select * into esc from public.escuelas e where e.cue = v_cue;

  select count(*) into habiles from generate_series(v_ini, v_fin, interval '1 day') d where extract(isodow from d) < 6 and not exists (select 1 from public.feriados f where f.fecha = d::date);
  select count(distinct a.fecha) into cargados from public.agenda_eventos a
  where a.ambito = v_ambito and a.cue = v_cue and a.fecha between v_ini and v_fin and extract(isodow from a.fecha) < 6 and not exists (select 1 from public.feriados f where f.fecha = a.fecha);

  if esc.id is null then
    ficha_ok := 0; dir_total := 0; dir_ok := 0; eoe_total := 0; eoe_ok := 0;
  else
    ficha_ok := (esc.nombre is not null and btrim(esc.nombre) <> '')::int
      + (esc.localidad is not null and btrim(esc.localidad) <> '')::int
      + (esc.calle is not null and btrim(esc.calle) <> '')::int
      + (esc.nu_calle is not null)::int
      + (esc.cp is not null)::int
      + (esc.entre_calle is not null and btrim(esc.entre_calle) <> '')::int
      + (esc.entre_calle_2 is not null and btrim(esc.entre_calle_2) <> '')::int
      + (esc.te is not null and btrim(esc.te) <> '')::int
      + (esc.email is not null and btrim(esc.email) <> '')::int
      + (esc.circuito_id is not null)::int
      + (esc.nudo_id is not null)::int;
    -- Cada integrante activo aporta 6 datos; si el equipo no tiene integrantes cuenta como un integrante sin datos.
    select greatest(count(*), 1) * 6,
      coalesce(sum((cuil is not null and btrim(cuil) <> '')::int + (email is not null and btrim(email) <> '')::int
        + (telefono is not null and btrim(telefono) <> '')::int + (toma_posesion is not null and btrim(toma_posesion) <> '')::int
        + (fecha_nacimiento is not null and btrim(fecha_nacimiento) <> '')::int + (revista_id is not null)::int), 0)
    into dir_total, dir_ok from public.equipo_directivo where escuela_id = esc.id and activo;
    select greatest(count(*), 1) * 6,
      coalesce(sum((cuil is not null and btrim(cuil) <> '')::int + (email is not null and btrim(email) <> '')::int
        + (telefono is not null and btrim(telefono) <> '')::int + (toma_posesion is not null and btrim(toma_posesion) <> '')::int
        + (fecha_nacimiento is not null and btrim(fecha_nacimiento) <> '')::int + (revista_id is not null)::int), 0)
    into eoe_total, eoe_ok from public.equipo_orientacion where escuela_id = esc.id and activo;
  end if;

  return jsonb_build_object(
    'ambito', v_ambito,
    'agenda', jsonb_build_object('habiles', habiles, 'cargados', cargados),
    'datos', jsonb_build_object('total', ficha_total + dir_total + eoe_total, 'completos', ficha_ok + dir_ok + eoe_ok,
      'ficha', jsonb_build_array(ficha_ok, ficha_total),
      'directivo', jsonb_build_array(dir_ok, dir_total),
      'eoe', jsonb_build_array(eoe_ok, eoe_total)));
end $$;

create or replace function public.home_indicadores_areal() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := public.eff_uid();
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_ini date;
  habiles int; labores int; agenda int; salidas int; conting int;
begin
  if public.app_role() is distinct from 'areal' then raise exception 'Sin permiso'; end if;
  v_ini := v_hoy - 29;
  select count(*) into habiles from generate_series(v_ini, v_hoy, interval '1 day') d where extract(isodow from d) < 6 and not exists (select 1 from public.feriados f where f.fecha = d::date);
  select count(distinct l.fecha) into labores from public.labores l
  where l.fecha between v_ini and v_hoy and extract(isodow from l.fecha) < 6 and not exists (select 1 from public.feriados f where f.fecha = l.fecha)
    and (l.user_id = v_uid or exists (select 1 from public.labor_inspectores li where li.labor_id = l.id and li.user_id = v_uid));
  select count(distinct ev.fecha) into agenda from public.eventos ev
  join public.evento_tipos t on t.id = ev.tipo_id
  where ev.user_id = v_uid and t.nombre = 'Agenda Anticipada' and t.rol = 'areal'
    and ev.fecha between v_ini and v_hoy and extract(isodow from ev.fecha) < 6 and not exists (select 1 from public.feriados f where f.fecha = ev.fecha);
  select count(*) into salidas from public.salidas s
  join public.salida_estados st on st.id = s.estado_id
  where s.visado_at is null and st.nombre <> 'Rechazada' and s.clave = any (public.claves_asignadas());
  select count(distinct c.cue) into conting from public.contingencias c
  where c.fecha = v_hoy and exists (select 1 from public.escuelas e where e.cue = c.cue and e.clave = any (public.claves_asignadas()));
  return jsonb_build_object('habiles', habiles, 'labores', labores, 'agenda', agenda, 'salidas', salidas, 'contingencias', conting);
end $$;
