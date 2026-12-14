create table public.nube_pizarra (
  unica boolean primary key default true check (unica),
  acceso uuid not null default gen_random_uuid() unique,
  consigna text not null default '',
  duracion integer check (duracion between 1 and 1440),
  tiempo_real boolean not null default true,
  multiples boolean not null default false,
  abierta boolean not null default false,
  finaliza timestamptz,
  check (length(consigna) <= 200)
);

create table public.nube_palabras (
  id bigint generated always as identity primary key,
  participante uuid not null,
  texto text not null check (char_length(texto) between 1 and 60),
  clave text not null,
  creada timestamptz not null default now(),
  unique (participante, clave)
);

insert into public.nube_pizarra (unica) values (true);
alter table public.nube_pizarra enable row level security;
alter table public.nube_palabras enable row level security;
revoke all on public.nube_pizarra, public.nube_palabras from public, anon, authenticated;

create function public.nube_estado(p_acceso uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('consigna', consigna, 'multiples', multiples,
    'abierta', abierta and (finaliza is null or finaliza > now()), 'finaliza', finaliza)
  from public.nube_pizarra where acceso = p_acceso
$$;

create function public.nube_enviar(p_acceso uuid, p_participante uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.nube_pizarra%rowtype; palabra text; clave_normalizada text;
begin
  select * into b from public.nube_pizarra where acceso = p_acceso for update;
  if not found or not b.abierta or (b.finaliza is not null and b.finaliza <= now()) then
    raise exception 'La pizarra no está recibiendo palabras.';
  end if;
  palabra := regexp_replace(btrim(coalesce(p_texto, '')), '\s+', ' ', 'g');
  if p_participante is null or char_length(palabra) not between 1 and 60 then
    raise exception 'Escribí un concepto de hasta 60 caracteres.';
  end if;
  clave_normalizada := lower(palabra);
  if exists (select 1 from public.nube_palabras where participante = p_participante and clave = clave_normalizada) then
    raise exception 'Ya enviaste ese concepto.';
  end if;
  if not b.multiples and exists (select 1 from public.nube_palabras where participante = p_participante) then
    raise exception 'Ya enviaste tu participación.';
  end if;
  insert into public.nube_palabras (participante, texto, clave) values (p_participante, palabra, clave_normalizada);
end $$;

create function public.nube_admin_estado()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare resultado jsonb;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  select jsonb_build_object('acceso', b.acceso, 'consigna', b.consigna, 'duracion', b.duracion,
    'tiempo_real', b.tiempo_real, 'multiples', b.multiples,
    'abierta', b.abierta and (b.finaliza is null or b.finaliza > now()), 'finaliza', b.finaliza,
    'palabras', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'texto', p.texto) order by p.id) from public.nube_palabras p), '[]'::jsonb))
  into resultado from public.nube_pizarra b;
  return resultado;
end $$;

create function public.nube_configurar(p_consigna text, p_duracion integer, p_tiempo_real boolean, p_multiples boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if length(btrim(coalesce(p_consigna, ''))) not between 1 and 200 then raise exception 'Completá la consigna (hasta 200 caracteres).'; end if;
  if p_duracion is not null and p_duracion not between 1 and 1440 then raise exception 'La duración debe ser de 1 a 1440 minutos.'; end if;
  if p_tiempo_real is null or p_multiples is null then raise exception 'Configuración inválida.'; end if;
  perform 1 from public.nube_pizarra where unica for update;
  if exists (select 1 from public.nube_pizarra where unica and abierta and (finaliza is null or finaliza > now())) then
    raise exception 'Finalizá la pizarra antes de cambiar la configuración.';
  end if;
  update public.nube_pizarra set consigna = btrim(p_consigna), duracion = p_duracion,
    tiempo_real = p_tiempo_real, multiples = p_multiples where unica;
end $$;

create function public.nube_accion(p_accion text, p_id bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare b public.nube_pizarra%rowtype;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  select * into b from public.nube_pizarra where unica for update;
  case p_accion
    when 'iniciar' then
      if b.abierta and (b.finaliza is null or b.finaliza > now()) then raise exception 'La pizarra ya está abierta.'; end if;
      if b.consigna = '' then raise exception 'Configurá primero la consigna.'; end if;
      update public.nube_pizarra set abierta = true, finaliza = case when duracion is null then null else now() + make_interval(mins => duracion) end where unica;
    when 'finalizar' then update public.nube_pizarra set abierta = false, finaliza = null where unica;
    when 'borrar' then delete from public.nube_palabras;
    when 'quitar' then
      delete from public.nube_palabras where id = p_id;
      if not found then raise exception 'La participación ya no existe.'; end if;
    else raise exception 'Acción inválida.';
  end case;
end $$;

revoke all on function public.nube_estado(uuid), public.nube_enviar(uuid, uuid, text),
  public.nube_admin_estado(), public.nube_configurar(text, integer, boolean, boolean), public.nube_accion(text, bigint)
  from public, anon, authenticated;
grant execute on function public.nube_estado(uuid), public.nube_enviar(uuid, uuid, text) to anon, authenticated;
grant execute on function public.nube_admin_estado(), public.nube_configurar(text, integer, boolean, boolean),
  public.nube_accion(text, bigint) to authenticated;
