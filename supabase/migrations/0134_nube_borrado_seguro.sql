create or replace function public.nube_accion(p_accion text, p_id bigint default null)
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
    when 'borrar' then delete from public.nube_palabras where id is not null;
    when 'quitar' then
      delete from public.nube_palabras where id = p_id;
      if not found then raise exception 'La participación ya no existe.'; end if;
    else raise exception 'Acción inválida.';
  end case;
end $$;
