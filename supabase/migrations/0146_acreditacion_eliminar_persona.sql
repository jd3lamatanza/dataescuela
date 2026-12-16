create function public.acreditacion_persona_eliminar(p_evento uuid, p_persona bigint, p_pin text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v public.labores_pin;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  perform 1 from public.acreditacion_eventos where id = p_evento for update;
  if not found then raise exception 'Evento inexistente'; end if;
  perform 1 from public.acreditacion_personas
    where id = p_persona and evento_id = p_evento for update;
  if not found then raise exception 'Acreditado inexistente en este evento'; end if;
  if exists (select 1 from public.acreditacion_personas where id = p_persona and envio_estado = 'enviando') then
    raise exception 'No se puede eliminar mientras se envía la constancia';
  end if;
  select * into v from public.labores_pin where id = true for update;
  if not found then return 'Todavía no hay un PIN configurado. Definilo en Configuración.'; end if;
  if v.bloqueado_hasta > now() then return 'PIN bloqueado temporalmente. Intentá nuevamente más tarde.'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' or extensions.crypt(p_pin, v.pin_hash) <> v.pin_hash then
    update public.labores_pin
      set intentos = case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end,
          bloqueado_hasta = case when (case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end) >= 5
            then now() + interval '15 minutes' else null end
      where id = true;
    return 'PIN incorrecto.';
  end if;
  update public.labores_pin set intentos = 0, bloqueado_hasta = null where id = true;
  delete from public.acreditacion_personas where id = p_persona and evento_id = p_evento;
  return null;
end $$;
revoke all on function public.acreditacion_persona_eliminar(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.acreditacion_persona_eliminar(uuid, bigint, text) to authenticated;
