create function public.acreditacion_candidatos_envio(p_evento uuid, p_solo_fuera_jd3 boolean)
returns table (id bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if p_solo_fuera_jd3 is null then raise exception 'Seleccioná el alcance del envío'; end if;
  if not exists (select 1 from public.acreditacion_eventos e where e.id = p_evento) then
    raise exception 'Evento inexistente';
  end if;
  return query
    select p.id
    from public.acreditacion_personas p
    where p.evento_id = p_evento
      and (p.envio_estado in ('pendiente', 'incierto')
        or (p.envio_estado = 'enviando' and p.envio_iniciado_en < now() - interval '10 minutes'))
      and (not p_solo_fuera_jd3 or p.escuela_externa is not null
        or exists (select 1 from public.acreditacion_escuelas_adicionales a
                   where a.persona_id = p.id and a.escuela_externa is not null))
    order by p.id
    limit 100;
end $$;

revoke all on function public.acreditacion_candidatos_envio(uuid, boolean) from public, anon;
grant execute on function public.acreditacion_candidatos_envio(uuid, boolean) to authenticated;
