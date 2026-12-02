-- Nombre del autor de cada evento de acreditación, visible para distritales y areales.
create function public.acreditacion_autores()
returns table (id uuid, nombre text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name
  from public.profiles p
  where public.app_role() in ('distrital', 'areal')
    and p.id in (select e.autor_id from public.acreditacion_eventos e where e.autor_id is not null)
$$;
revoke all on function public.acreditacion_autores() from public, anon;
grant execute on function public.acreditacion_autores() to authenticated;
