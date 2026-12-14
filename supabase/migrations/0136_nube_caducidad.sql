create extension if not exists pg_cron;

alter table public.nube_pizarra add column vence_en timestamptz;

-- Las pizarras anteriores no registraban el inicio. Se usa el inicio calculable
-- o la primera participación; si no hay ninguno, se cuenta desde la migración.
update public.nube_pizarra b
set vence_en = least(
  coalesce(case when b.abierta and b.finaliza is not null and b.duracion is not null
    then b.finaliza - make_interval(mins => b.duracion) end, 'infinity'::timestamptz),
  coalesce((select min(p.creada) from public.nube_palabras p), 'infinity'::timestamptz),
  now()
) + interval '24 hours'
where b.unica and (b.abierta or exists (select 1 from public.nube_palabras));

create function public.nube_reiniciar_datos()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.nube_palabras where id is not null;
  update public.nube_pizarra set acceso = gen_random_uuid(), consigna = '', duracion = null,
    tiempo_real = true, multiples = false, bloquear_espacios = false, abierta = false,
    finaliza = null, vence_en = null where unica;
end $$;

create function public.nube_expirar()
returns void language plpgsql security definer set search_path = public as $$
declare fecha timestamptz;
begin
  select vence_en into fecha from public.nube_pizarra where unica for update;
  if fecha is not null and fecha <= clock_timestamp() then
    perform public.nube_reiniciar_datos();
  end if;
end $$;

revoke all on function public.nube_reiniciar_datos(), public.nube_expirar() from public, anon, authenticated;

create or replace function public.nube_estado(p_acceso uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('consigna', consigna, 'multiples', multiples,
    'bloquear_espacios', bloquear_espacios,
    'abierta', abierta and (finaliza is null or finaliza > clock_timestamp()), 'finaliza', finaliza)
  from public.nube_pizarra
  where acceso = p_acceso and (vence_en is null or vence_en > clock_timestamp())
$$;

create or replace function public.nube_admin_estado()
returns jsonb language plpgsql security definer set search_path = public as $$
declare resultado jsonb;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  perform public.nube_expirar();
  select jsonb_build_object('acceso', b.acceso, 'consigna', b.consigna, 'duracion', b.duracion,
    'tiempo_real', b.tiempo_real, 'multiples', b.multiples, 'bloquear_espacios', b.bloquear_espacios,
    'abierta', b.abierta and (b.finaliza is null or b.finaliza > clock_timestamp()),
    'finaliza', b.finaliza, 'vence_en', b.vence_en,
    'palabras', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'texto', p.texto) order by p.id) from public.nube_palabras p), '[]'::jsonb))
  into resultado from public.nube_pizarra b;
  return resultado;
end $$;

create or replace function public.nube_configurar(p_consigna text, p_duracion integer, p_tiempo_real boolean, p_multiples boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if length(btrim(coalesce(p_consigna, ''))) not between 1 and 200 then raise exception 'Completá la consigna (hasta 200 caracteres).'; end if;
  if p_duracion is not null and p_duracion not between 1 and 1440 then raise exception 'La duración debe ser de 1 a 1440 minutos.'; end if;
  if p_tiempo_real is null or p_multiples is null then raise exception 'Configuración inválida.'; end if;
  perform 1 from public.nube_pizarra where unica for update;
  perform public.nube_expirar();
  if exists (select 1 from public.nube_pizarra where unica and abierta and (finaliza is null or finaliza > clock_timestamp())) then
    raise exception 'Finalizá la pizarra antes de cambiar la configuración.';
  end if;
  update public.nube_pizarra set consigna = btrim(p_consigna), duracion = p_duracion,
    tiempo_real = p_tiempo_real, multiples = p_multiples where unica;
end $$;

create or replace function public.nube_accion(p_accion text, p_id bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare b public.nube_pizarra%rowtype; instante timestamptz; vencimiento timestamptz;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  select * into b from public.nube_pizarra where unica for update;
  if b.vence_en is not null and b.vence_en <= clock_timestamp() then
    perform public.nube_expirar();
    select * into b from public.nube_pizarra where unica;
  end if;
  case p_accion
    when 'iniciar' then
      instante := clock_timestamp();
      if b.abierta and (b.finaliza is null or b.finaliza > instante) then raise exception 'La pizarra ya está abierta.'; end if;
      if b.consigna = '' then raise exception 'Configurá primero la consigna.'; end if;
      vencimiento := coalesce(b.vence_en, instante + interval '24 hours');
      update public.nube_pizarra set abierta = true, vence_en = vencimiento,
        finaliza = case when duracion is null then vencimiento
          else least(vencimiento, instante + make_interval(mins => duracion)) end where unica;
    when 'finalizar' then update public.nube_pizarra set abierta = false, finaliza = null where unica;
    when 'borrar' then perform public.nube_reiniciar_datos();
    when 'quitar' then
      delete from public.nube_palabras where id = p_id;
      if not found then raise exception 'La participación ya no existe.'; end if;
    else raise exception 'Acción inválida.';
  end case;
end $$;

create or replace function public.nube_enviar(p_acceso uuid, p_participante uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.nube_pizarra%rowtype; palabra text; clave_normalizada text;
begin
  select * into b from public.nube_pizarra where acceso = p_acceso for update;
  if not found or not b.abierta or (b.finaliza is not null and b.finaliza <= clock_timestamp())
      or (b.vence_en is not null and b.vence_en <= clock_timestamp()) then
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
  if exists (select 1 from public.nube_palabras where participante = p_participante and public.nube_normalizar(texto) = palabra) then
    raise exception 'Ya enviaste ese concepto.';
  end if;
  if not b.multiples and exists (select 1 from public.nube_palabras where participante = p_participante) then
    raise exception 'Ya enviaste tu participación.';
  end if;
  insert into public.nube_palabras (participante, texto, clave) values (p_participante, palabra, clave_normalizada);
end $$;

select cron.schedule('dataescuela-nube-expirar', '* * * * *', 'select public.nube_expirar()');
notify pgrst, 'reload schema';
