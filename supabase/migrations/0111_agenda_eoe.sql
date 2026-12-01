-- Agenda del EOE: misma agenda que la directiva (ámbito 'eoe'), supervisable solo por inspectores de Psicología.

create function public.es_inspector_psicologia() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.inspectores i
    join public.modalidades_inspeccion m on m.id = i.modalidad_id
    where i.user_id = public.eff_uid() and public.app_role() = 'areal' and lower(m.nombre) like 'psicolog%'
  )
$$;
revoke all on function public.es_inspector_psicologia() from public, anon;
grant execute on function public.es_inspector_psicologia() to authenticated;

insert into public.agenda_tipos (ambito, nombre, orden)
select 'eoe', nombre, orden from public.agenda_tipos where ambito = 'directivo'
on conflict do nothing;

create or replace function public.mi_perfil() returns jsonb
language sql stable security definer set search_path = public as $$
  with sim as (select (select a.name from public.simulaciones s join public.profiles a on a.id = s.actor_id where s.actor_id = auth.uid()) as simulador)
  select to_jsonb(p) || jsonb_build_object('simulador', sim.simulador, 'psicologia', public.es_inspector_psicologia())
    || case when sim.simulador is not null then jsonb_build_object('must_change', false) else '{}'::jsonb end
  from public.profiles p, sim where p.id = public.eff_uid() and p.active
$$;

create policy agenda_tipos_psicologia on public.agenda_tipos for select to authenticated
  using (ambito = 'eoe' and public.es_inspector_psicologia());

-- Los equipos (directivo y EOE) gestionan su propia agenda
create or replace function public.agenda_equipo_guardar(
  p_id bigint, p_fecha date, p_hora time, p_hora_fin time, p_lugar text, p_participantes text,
  p_tipo bigint, p_condicion text, p_obs text
) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_ambito text := public.agenda_ambito();
  v_cue text := nullif(btrim(public.app_cue()), '');
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_id bigint;
begin
  if v_ambito is null or v_cue is null then raise exception 'Sin permiso'; end if;
  if p_fecha is null or p_hora is null then raise exception 'Indicá la fecha y la hora'; end if;
  if p_hora_fin is not null and p_hora_fin <= p_hora then raise exception 'La hora de finalización debe ser posterior al inicio'; end if;
  if length(btrim(coalesce(p_lugar, ''))) not between 2 and 200 then raise exception 'Completá el lugar'; end if;
  if length(coalesce(p_participantes, '')) > 500 then raise exception 'Los participantes son demasiado largos'; end if;
  if length(coalesce(p_obs, '')) > 2000 then raise exception 'Las observaciones son demasiado largas'; end if;
  if p_condicion not in ('planificada', 'emergente') then raise exception 'Elegí la condición'; end if;
  if p_condicion = 'emergente' and p_fecha > v_hoy then raise exception 'Un evento emergente no se puede cargar de manera anticipada'; end if;
  if not exists (select 1 from public.agenda_tipos t where t.id = p_tipo and t.ambito = v_ambito and (t.activo or exists (
    select 1 from public.agenda_eventos x where x.id = p_id and x.tipo_id = p_tipo))) then
    raise exception 'Elegí un tipo de evento válido';
  end if;
  if p_id is null then
    insert into public.agenda_eventos (ambito, cue, fecha, hora, hora_fin, lugar, participantes, tipo_id, condicion, observaciones, creado_por)
    values (v_ambito, v_cue, p_fecha, p_hora, p_hora_fin, btrim(p_lugar), btrim(coalesce(p_participantes, '')), p_tipo, p_condicion,
      btrim(coalesce(p_obs, '')), public.eff_uid())
    returning id into v_id;
  else
    update public.agenda_eventos set fecha = p_fecha, hora = p_hora, hora_fin = p_hora_fin, lugar = btrim(p_lugar),
      participantes = btrim(coalesce(p_participantes, '')), tipo_id = p_tipo, condicion = p_condicion,
      observaciones = btrim(coalesce(p_obs, '')), updated_at = now()
    where id = p_id and ambito = v_ambito and cue = v_cue returning id into v_id;
    if v_id is null then raise exception 'Evento no encontrado'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.agenda_equipo_eliminar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_ambito text := public.agenda_ambito();
begin
  if v_ambito is null then raise exception 'Sin permiso'; end if;
  delete from public.agenda_eventos where id = p_id and ambito = v_ambito and cue = public.app_cue();
  if not found then raise exception 'Evento no encontrado'; end if;
end $$;

-- Supervisión por ámbito: 'directivo' para cualquier inspector, 'eoe' solo para Psicología
drop function public.agenda_supervision(date, date);
create function public.agenda_supervision(p_desde date, p_hasta date, p_ambito text default 'directivo')
returns table (
  id bigint, fecha date, hora time, hora_fin time, lugar text, participantes text, tipo_id bigint, tipo text,
  condicion text, observaciones text, cue text, clave text, escuela text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'areal' then raise exception 'Sin permiso'; end if;
  if p_ambito not in ('directivo', 'eoe') then raise exception 'Ámbito inválido'; end if;
  if p_ambito = 'eoe' and not public.es_inspector_psicologia() then raise exception 'Sin permiso'; end if;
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
    where a.ambito = p_ambito and a.fecha between p_desde and p_hasta
    order by a.fecha, a.hora, a.id;
end $$;
revoke all on function public.agenda_supervision(date, date, text) from public, anon;
grant execute on function public.agenda_supervision(date, date, text) to authenticated;
