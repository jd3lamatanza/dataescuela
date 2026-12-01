-- Agenda de equipos: agenda anticipada del equipo directivo (rol escolar).
-- El ámbito permite reutilizar las mismas tablas para la agenda del EOE.
create table public.agenda_tipos (
  id bigint generated always as identity primary key,
  ambito text not null check (ambito in ('directivo', 'eoe')),
  nombre text not null check (length(btrim(nombre)) between 2 and 100),
  orden integer not null default 0,
  activo boolean not null default true
);
create unique index agenda_tipos_unico on public.agenda_tipos (ambito, lower(btrim(nombre)));

insert into public.agenda_tipos (ambito, nombre, orden)
select 'directivo', n, o from unnest(array[
  'REEB', 'Visita Áulica', 'Acompañamiento a Docentes', 'Supervisión y Asesoramientos', 'Plenaria', 'Jornada Institucional',
  'Convocatorias', 'S/C', 'Atención a Comunidad', 'Mesa de Inclusión', 'Mesa Territorial', 'Evento Escolar', 'A cargo de Grupo', 'Otros'
]) with ordinality as t(n, o);

create table public.agenda_eventos (
  id bigint generated always as identity primary key,
  ambito text not null check (ambito in ('directivo', 'eoe')),
  cue text not null,
  fecha date not null,
  hora time not null,
  hora_fin time,
  lugar text not null check (length(btrim(lugar)) between 2 and 200),
  participantes text not null default '' check (length(participantes) <= 500),
  tipo_id bigint not null references public.agenda_tipos(id),
  condicion text not null check (condicion in ('planificada', 'emergente')),
  observaciones text not null default '' check (length(observaciones) <= 2000),
  creado_por uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (hora_fin is null or hora_fin > hora)
);
create index agenda_eventos_cue_fecha_idx on public.agenda_eventos (ambito, cue, fecha);

alter table public.agenda_tipos enable row level security;
alter table public.agenda_eventos enable row level security;
revoke all on public.agenda_tipos, public.agenda_eventos from public, anon, authenticated;
grant select on public.agenda_tipos, public.agenda_eventos to authenticated;

create function public.agenda_ambito() returns text
language sql stable security definer set search_path = public as $$
  select case public.app_role() when 'escolar' then 'directivo' when 'eoe' then 'eoe' end
$$;

create policy agenda_tipos_sel on public.agenda_tipos for select to authenticated
  using (ambito = public.agenda_ambito());
create policy agenda_eventos_sel on public.agenda_eventos for select to authenticated
  using (ambito = public.agenda_ambito() and cue = public.app_cue());

create function public.agenda_equipo_guardar(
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
  -- Solo la cuenta del equipo directivo (escolar) gestiona esta agenda por ahora.
  if v_ambito is distinct from 'directivo' or v_cue is null then raise exception 'Sin permiso'; end if;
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

create function public.agenda_equipo_eliminar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.agenda_ambito() is distinct from 'directivo' then raise exception 'Sin permiso'; end if;
  delete from public.agenda_eventos where id = p_id and ambito = 'directivo' and cue = public.app_cue();
  if not found then raise exception 'Evento no encontrado'; end if;
end $$;

revoke all on function public.agenda_ambito(), public.agenda_equipo_guardar(bigint, date, time, time, text, text, bigint, text, text),
  public.agenda_equipo_eliminar(bigint) from public, anon;
grant execute on function public.agenda_ambito(), public.agenda_equipo_guardar(bigint, date, time, time, text, text, bigint, text, text),
  public.agenda_equipo_eliminar(bigint) to authenticated;
