alter table public.actas_configuracion
  add column gemini_prompt text not null default '' check (length(gemini_prompt) <= 4000);

create function public.gemini_config_obtener() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.tiene_permiso_avanzado(), false) then raise exception 'Sin permiso'; end if;
  return jsonb_build_object(
    'prompt', coalesce((select c.gemini_prompt from public.actas_configuracion c where c.id), ''),
    'clave_configurada', exists (select 1 from vault.secrets s where s.name = 'dataescuela_gemini_api_key')
  );
end $$;

create function public.gemini_config_guardar(p_prompt text, p_clave text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare secreto uuid; cantidad bigint;
begin
  if not coalesce(public.tiene_permiso_avanzado(), false) then raise exception 'Sin permiso'; end if;
  if p_prompt is null or length(p_prompt) > 4000 then raise exception 'Personalización inválida'; end if;
  if p_clave is not null and (length(p_clave) not between 10 and 512 or p_clave !~ '^[A-Za-z0-9_-]+$') then
    raise exception 'Clave de API inválida';
  end if;
  if p_clave is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('dataescuela_gemini_api_key'));
    select count(*) into cantidad from vault.secrets s where s.name = 'dataescuela_gemini_api_key';
    if cantidad > 1 then raise exception 'No se pudo identificar una clave única'; end if;
    if cantidad = 0 then
      perform vault.create_secret(p_clave, 'dataescuela_gemini_api_key', 'Clave de API Gemini');
    else
      select s.id into secreto from vault.secrets s where s.name = 'dataescuela_gemini_api_key';
      perform vault.update_secret(secreto, p_clave, 'dataescuela_gemini_api_key', 'Clave de API Gemini');
    end if;
  end if;
  insert into public.actas_configuracion(id, gemini_prompt, updated_at) values (true, btrim(p_prompt), now())
    on conflict (id) do update set gemini_prompt = excluded.gemini_prompt, updated_at = excluded.updated_at;
end $$;

create function public.gemini_clave_lectura() returns text
language plpgsql stable security definer set search_path = '' as $$
declare clave text; cantidad bigint;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Sin permiso'; end if;
  select count(*) into cantidad from vault.secrets s where s.name = 'dataescuela_gemini_api_key';
  if cantidad > 1 then raise exception 'No se pudo identificar una clave única'; end if;
  select s.decrypted_secret into clave from vault.decrypted_secrets s where s.name = 'dataescuela_gemini_api_key';
  return clave;
end $$;

revoke all on function public.gemini_config_obtener(), public.gemini_config_guardar(text, text), public.gemini_clave_lectura()
  from public, anon, authenticated;
grant execute on function public.gemini_config_obtener(), public.gemini_config_guardar(text, text) to authenticated;
grant execute on function public.gemini_clave_lectura() to service_role;
