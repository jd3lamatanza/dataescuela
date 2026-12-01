-- Escuelas asignadas al inspector, con o sin eventos de agenda, para el selector de supervisión.
create function public.agenda_supervision_escuelas()
returns table (cue text, clave text, escuela text)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'areal' then raise exception 'Sin permiso'; end if;
  return query
    select x.cue, x.clave, coalesce(x.nombre, '') from public.escuelas x
    where x.clave = any (public.claves_asignadas()) and x.cue is not null
    order by x.clave;
end $$;
revoke all on function public.agenda_supervision_escuelas() from public, anon;
grant execute on function public.agenda_supervision_escuelas() to authenticated;
