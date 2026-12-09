create function public.acreditacion_constancia_puede_ver(p_persona bigint, p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    public.acreditacion_escolar_puede_ver(p_persona, p_evento)
    or (
      ((public.app_role() = 'distrital' and public.real_role() = 'distrital')
        or (public.app_role() = 'areal' and public.real_role() in ('areal', 'distrital')))
      and exists (select 1 from public.acreditacion_personas p
                  where p.id = p_persona and p.evento_id = p_evento)
    ), false)
$$;
revoke all on function public.acreditacion_constancia_puede_ver(bigint, uuid) from public, anon;
grant execute on function public.acreditacion_constancia_puede_ver(bigint, uuid) to authenticated;
