-- Indicadores del home para las cuentas escolar y eoe: carga de agenda del mes y carga de datos de la escuela.
create function public.home_indicadores() returns jsonb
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

  select count(*) into habiles from generate_series(v_ini, v_fin, interval '1 day') d where extract(isodow from d) < 6;
  select count(distinct a.fecha) into cargados from public.agenda_eventos a
  where a.ambito = v_ambito and a.cue = v_cue and a.fecha between v_ini and v_fin and extract(isodow from a.fecha) < 6;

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
revoke all on function public.home_indicadores() from public, anon;
grant execute on function public.home_indicadores() to authenticated;
