-- Cada usuario (distrital o areal) tiene una sala con enlace fijo. La sala y todas sus
-- pizarras duran 24 horas como máximo y caducan cuando el usuario deja el módulo.
create table public.nube_salas (
  propietario uuid primary key references public.profiles(id) on delete cascade,
  acceso uuid not null default gen_random_uuid() unique,
  vence_en timestamptz not null default clock_timestamp() + interval '24 hours',
  latido_en timestamptz not null default clock_timestamp(),
  consigna text not null default '' check (length(consigna) <= 200),
  duracion integer check (duracion between 1 and 1440),
  tiempo_real boolean not null default true,
  multiples boolean not null default false,
  bloquear_espacios boolean not null default false,
  abierta boolean not null default false,
  finaliza timestamptz
);
alter table public.nube_salas enable row level security;
revoke all on public.nube_salas from public, anon, authenticated;

-- El modelo anterior tenía una única pizarra global y no se puede asignar a un usuario.
delete from public.nube_palabras where id is not null;
alter table public.nube_palabras
  add column sala uuid not null references public.nube_salas(propietario) on delete cascade;
create index nube_palabras_sala on public.nube_palabras(sala);

create or replace function public.nube_expirar()
returns void language sql security definer set search_path = public as $$
  delete from public.nube_salas
  where vence_en <= clock_timestamp() or latido_en <= clock_timestamp() - interval '90 seconds'
$$;

create function public.nube_sala_propia()
returns public.nube_salas language plpgsql security definer set search_path = public as $$
declare s public.nube_salas;
begin
  if public.app_role() is null or public.app_role() not in ('distrital', 'areal') then raise exception 'Sin permiso'; end if;
  select * into s from public.nube_salas where propietario = public.eff_uid() for update;
  if not found or s.vence_en <= clock_timestamp() or s.latido_en <= clock_timestamp() - interval '90 seconds' then
    raise exception 'La sesión de la pizarra terminó. Volvé a abrir el módulo.';
  end if;
  return s;
end $$;

create function public.nube_sala_latido()
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.app_role() is null or public.app_role() not in ('distrital', 'areal') then raise exception 'Sin permiso'; end if;
  perform public.nube_expirar();
  insert into public.nube_salas (propietario) values (public.eff_uid())
    on conflict (propietario) do update set latido_en = clock_timestamp();
end $$;

create function public.nube_sala_cerrar()
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.app_role() is null or public.app_role() not in ('distrital', 'areal') then raise exception 'Sin permiso'; end if;
  delete from public.nube_salas where propietario = public.eff_uid();
end $$;

create or replace function public.nube_estado(p_acceso uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('consigna', consigna, 'multiples', multiples,
    'bloquear_espacios', bloquear_espacios,
    'abierta', abierta and (finaliza is null or finaliza > clock_timestamp()), 'finaliza', finaliza)
  from public.nube_salas
  where acceso = p_acceso and vence_en > clock_timestamp() and latido_en > clock_timestamp() - interval '90 seconds'
$$;

create or replace function public.nube_admin_estado()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare resultado jsonb;
begin
  if public.app_role() is null or public.app_role() not in ('distrital', 'areal') then raise exception 'Sin permiso'; end if;
  select jsonb_build_object('acceso', s.acceso, 'consigna', s.consigna, 'duracion', s.duracion,
    'tiempo_real', s.tiempo_real, 'multiples', s.multiples, 'bloquear_espacios', s.bloquear_espacios,
    'abierta', s.abierta and (s.finaliza is null or s.finaliza > clock_timestamp()),
    'finaliza', s.finaliza, 'vence_en', s.vence_en,
    'palabras', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'texto', p.texto) order by p.id)
      from public.nube_palabras p where p.sala = s.propietario), '[]'::jsonb))
  into resultado from public.nube_salas s
  where s.propietario = public.eff_uid() and s.vence_en > clock_timestamp()
    and s.latido_en > clock_timestamp() - interval '90 seconds';
  return resultado;
end $$;

create or replace function public.nube_configurar(p_consigna text, p_duracion integer, p_tiempo_real boolean, p_multiples boolean)
returns void language plpgsql security definer set search_path = public as $$
declare s public.nube_salas;
begin
  s := public.nube_sala_propia();
  if length(btrim(coalesce(p_consigna, ''))) not between 1 and 200 then raise exception 'Completá la consigna (hasta 200 caracteres).'; end if;
  if p_duracion is not null and p_duracion not between 1 and 1440 then raise exception 'La duración debe ser de 1 a 1440 minutos.'; end if;
  if p_tiempo_real is null or p_multiples is null then raise exception 'Configuración inválida.'; end if;
  if s.abierta and (s.finaliza is null or s.finaliza > clock_timestamp()) then
    raise exception 'Finalizá la pizarra antes de cambiar la configuración.';
  end if;
  update public.nube_salas set consigna = btrim(p_consigna), duracion = p_duracion,
    tiempo_real = p_tiempo_real, multiples = p_multiples where propietario = s.propietario;
end $$;

create or replace function public.nube_configurar_v2(p_consigna text, p_duracion integer, p_tiempo_real boolean, p_multiples boolean, p_bloquear_espacios boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_bloquear_espacios is null then raise exception 'Configuración inválida.'; end if;
  perform public.nube_configurar(p_consigna, p_duracion, p_tiempo_real, p_multiples);
  update public.nube_salas set bloquear_espacios = p_bloquear_espacios where propietario = public.eff_uid();
end $$;

create or replace function public.nube_accion(p_accion text, p_id bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare s public.nube_salas; instante timestamptz;
begin
  s := public.nube_sala_propia();
  case p_accion
    when 'iniciar' then
      instante := clock_timestamp();
      if s.abierta and (s.finaliza is null or s.finaliza > instante) then raise exception 'La pizarra ya está abierta.'; end if;
      if s.consigna = '' then raise exception 'Configurá primero la consigna.'; end if;
      update public.nube_salas set abierta = true,
        finaliza = case when duracion is null then vence_en
          else least(vence_en, instante + make_interval(mins => duracion)) end
        where propietario = s.propietario;
    when 'finalizar' then
      update public.nube_salas set abierta = false, finaliza = null where propietario = s.propietario;
    when 'borrar' then
      delete from public.nube_palabras where sala = s.propietario;
      update public.nube_salas set consigna = '', duracion = null, tiempo_real = true, multiples = false,
        bloquear_espacios = false, abierta = false, finaliza = null where propietario = s.propietario;
    when 'quitar' then
      delete from public.nube_palabras where id = p_id and sala = s.propietario;
      if not found then raise exception 'La participación ya no existe.'; end if;
    else raise exception 'Acción inválida.';
  end case;
end $$;

create or replace function public.nube_enviar(p_acceso uuid, p_participante uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.nube_salas; palabra text; clave_normalizada text;
begin
  select * into b from public.nube_salas where acceso = p_acceso for update;
  if not found or not b.abierta or (b.finaliza is not null and b.finaliza <= clock_timestamp())
      or b.vence_en <= clock_timestamp() or b.latido_en <= clock_timestamp() - interval '90 seconds' then
    raise exception 'La pizarra no está recibiendo palabras.';
  end if;
  palabra := public.nube_normalizar(p_texto);
  if p_participante is null or char_length(palabra) not between 1 and 60 then
    raise exception 'Escribí un concepto con letras o números (hasta 60 caracteres).';
  end if;
  if b.bloquear_espacios and position(' ' in palabra) > 0 then
    raise exception 'Escribí una sola palabra, sin espacios.';
  end if;
  clave_normalizada := lower(palabra);
  if exists (select 1 from public.nube_palabras where sala = b.propietario and participante = p_participante and public.nube_normalizar(texto) = palabra) then
    raise exception 'Ya enviaste ese concepto.';
  end if;
  if not b.multiples and exists (select 1 from public.nube_palabras where sala = b.propietario and participante = p_participante) then
    raise exception 'Ya enviaste tu participación.';
  end if;
  insert into public.nube_palabras (sala, participante, texto, clave) values (b.propietario, p_participante, palabra, clave_normalizada);
end $$;

drop function public.nube_reiniciar_datos();
drop table public.nube_pizarra;

revoke all on function public.nube_sala_propia() from public, anon, authenticated;
revoke all on function public.nube_sala_latido(), public.nube_sala_cerrar() from public, anon, authenticated;
grant execute on function public.nube_sala_latido(), public.nube_sala_cerrar() to authenticated;
revoke all on function public.nube_admin_estado(), public.nube_configurar(text, integer, boolean, boolean),
  public.nube_configurar_v2(text, integer, boolean, boolean, boolean), public.nube_accion(text, bigint) from public, anon;
grant execute on function public.nube_admin_estado(), public.nube_configurar(text, integer, boolean, boolean),
  public.nube_configurar_v2(text, integer, boolean, boolean, boolean), public.nube_accion(text, bigint) to authenticated;
revoke all on function public.nube_expirar() from public, anon, authenticated;
notify pgrst, 'reload schema';
