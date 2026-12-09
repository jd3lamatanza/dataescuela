alter policy actas_configuracion_lectura on public.actas_configuracion
  using ((public.app_role() = 'areal' and public.real_role() in ('areal', 'distrital'))
    or (public.app_role() = 'distrital' and public.real_role() = 'distrital'));

create function public.actas_supervision_inspectores()
returns table (id uuid, nombre text, nivel_o_modalidad text, activo boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'distrital' or public.real_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  return query
    select p.id, coalesce(nullif(btrim(i.nombre), ''), nullif(btrim(p.name), ''), 'Inspector sin nombre'),
      i.nivel_o_modalidad, p.active
    from public.profiles p
    left join lateral (select ins.nombre, ins.nivel_o_modalidad from public.inspectores ins where ins.user_id = p.id order by ins.id limit 1) i on true
    where p.role = 'areal' and (p.active or exists (select 1 from public.actas_areales a where a.usuario_id = p.id))
    order by 2, p.id;
end $$;

create function public.actas_supervision_listar(
  p_inspector uuid default null, p_busqueda text default '', p_desde date default null, p_hasta date default null,
  p_orden text default 'recientes', p_lim integer default 15, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare resultado jsonb;
begin
  if public.app_role() is distinct from 'distrital' or public.real_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if p_lim is null or p_lim not between 1 and 100 or p_offset is null or p_offset < 0
    or p_orden is null or p_orden not in ('recientes', 'antiguas', 'titulo', 'inspector')
    or (p_desde is not null and p_hasta is not null and p_desde > p_hasta) then raise exception 'Filtros inválidos'; end if;
  with filtradas as (
    select a.id, a.usuario_id, a.titulo, a.created_at, a.updated_at,
      coalesce(nullif(btrim(i.nombre), ''), nullif(btrim(p.name), ''), 'Inspector sin nombre') inspector,
      i.nivel_o_modalidad
    from public.actas_areales a
    join public.profiles p on p.id = a.usuario_id
    left join lateral (select ins.nombre, ins.nivel_o_modalidad from public.inspectores ins where ins.user_id = a.usuario_id order by ins.id limit 1) i on true
    where not a.eliminando
      and (p_inspector is null or a.usuario_id = p_inspector)
      and (coalesce(btrim(p_busqueda), '') = '' or a.titulo ilike '%' || replace(replace(replace(btrim(p_busqueda), '\', '\\'), '%', '\%'), '_', '\_') || '%')
      and (p_desde is null or (a.updated_at at time zone 'America/Argentina/Buenos_Aires')::date >= p_desde)
      and (p_hasta is null or (a.updated_at at time zone 'America/Argentina/Buenos_Aires')::date <= p_hasta)
  ), ordenadas as (
    select *, row_number() over (order by
      case when p_orden = 'recientes' then updated_at end desc,
      case when p_orden = 'antiguas' then updated_at end asc,
      case when p_orden = 'titulo' then lower(titulo) end asc,
      case when p_orden = 'inspector' then lower(inspector) end asc, id asc) posicion from filtradas
  ), pagina as (select * from ordenadas order by posicion limit p_lim offset p_offset)
  select jsonb_build_object('total', (select count(*) from filtradas),
    'filas', coalesce((select jsonb_agg(to_jsonb(pagina) - 'posicion' order by posicion) from pagina), '[]'::jsonb)) into resultado;
  return resultado;
end $$;
revoke all on function public.actas_supervision_inspectores(), public.actas_supervision_listar(uuid,text,date,date,text,integer,integer) from public, anon;
grant execute on function public.actas_supervision_inspectores(), public.actas_supervision_listar(uuid,text,date,date,text,integer,integer) to authenticated;
