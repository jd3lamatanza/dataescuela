alter table public.nube_pizarra
  add column bloquear_espacios boolean not null default false;

create or replace function public.nube_estado(p_acceso uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('consigna', consigna, 'multiples', multiples,
    'bloquear_espacios', bloquear_espacios,
    'abierta', abierta and (finaliza is null or finaliza > now()), 'finaliza', finaliza)
  from public.nube_pizarra where acceso = p_acceso
$$;

create or replace function public.nube_admin_estado()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare resultado jsonb;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  select jsonb_build_object('acceso', b.acceso, 'consigna', b.consigna, 'duracion', b.duracion,
    'tiempo_real', b.tiempo_real, 'multiples', b.multiples, 'bloquear_espacios', b.bloquear_espacios,
    'abierta', b.abierta and (b.finaliza is null or b.finaliza > now()), 'finaliza', b.finaliza,
    'palabras', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'texto', p.texto) order by p.id) from public.nube_palabras p), '[]'::jsonb))
  into resultado from public.nube_pizarra b;
  return resultado;
end $$;

-- Se conserva la función anterior para clientes que todavía no actualizaron la página.
create function public.nube_configurar_v2(p_consigna text, p_duracion integer, p_tiempo_real boolean, p_multiples boolean, p_bloquear_espacios boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_bloquear_espacios is null then raise exception 'Configuración inválida.'; end if;
  perform public.nube_configurar(p_consigna, p_duracion, p_tiempo_real, p_multiples);
  update public.nube_pizarra set bloquear_espacios = p_bloquear_espacios where unica;
end $$;
revoke all on function public.nube_configurar_v2(text, integer, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.nube_configurar_v2(text, integer, boolean, boolean, boolean) to authenticated;

create or replace function public.nube_enviar(p_acceso uuid, p_participante uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.nube_pizarra%rowtype; palabra text; clave_normalizada text;
begin
  select * into b from public.nube_pizarra where acceso = p_acceso for update;
  if not found or not b.abierta or (b.finaliza is not null and b.finaliza <= now()) then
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

notify pgrst, 'reload schema';
