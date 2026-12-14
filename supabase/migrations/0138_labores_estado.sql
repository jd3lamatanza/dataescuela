-- Estado de las labores: lo cambia solo el distrito (con PIN) y queda registrado en el historial de la labor.
alter table public.labores
  add column estado text not null default 'Pendiente'
    check (estado in ('Pendiente', 'Vista por JD3', 'Observada', 'Solicitud de Corrección', 'Incompleta')),
  add column estado_en timestamptz;

create table public.labor_historial (
  id bigint generated always as identity primary key,
  labor_id bigint not null references public.labores (id) on delete cascade,
  tipo text not null check (tipo in ('estado', 'edicion')),
  estado text,
  comentario text,
  usuario_id uuid references public.profiles (id) on delete set null,
  usuario text not null,
  created_at timestamptz not null default now()
);
create index labor_historial_labor_idx on public.labor_historial (labor_id, id desc);
alter table public.labor_historial enable row level security;
create policy laborhist_sel on public.labor_historial for select to authenticated using (public._labor_visible(labor_id));
revoke insert, update, delete on public.labor_historial from anon, authenticated;

-- PIN del distrito: no es consultable por los clientes.
create table public.labores_pin (
  id boolean primary key default true check (id),
  pin_hash text not null,
  intentos integer not null default 0,
  bloqueado_hasta timestamptz,
  actualizado_en timestamptz not null default now()
);
alter table public.labores_pin enable row level security;
revoke all on public.labores_pin from public, anon, authenticated;

create or replace function public.labor_pin_configurado() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_role() = 'distrital' and exists (select 1 from public.labores_pin)
$$;

create or replace function public.labor_pin_guardar(p_nuevo text, p_anterior text default null) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v public.labores_pin;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if p_nuevo is null or p_nuevo !~ '^[0-9]{4,8}$' then return 'El PIN debe tener entre 4 y 8 números.'; end if;
  select * into v from public.labores_pin for update;
  if found then
    if v.bloqueado_hasta > now() then return 'PIN bloqueado temporalmente. Intentá nuevamente más tarde.'; end if;
    if p_anterior is null or extensions.crypt(p_anterior, v.pin_hash) <> v.pin_hash then
      update public.labores_pin set intentos = case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end,
        bloqueado_hasta = case when (case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end) >= 5 then now() + interval '15 minutes' else null end;
      return 'El PIN actual es incorrecto.';
    end if;
    update public.labores_pin set pin_hash = extensions.crypt(p_nuevo, extensions.gen_salt('bf')), intentos = 0, bloqueado_hasta = null, actualizado_en = now();
  else
    insert into public.labores_pin (pin_hash) values (extensions.crypt(p_nuevo, extensions.gen_salt('bf')));
  end if;
  return null;
end $$;

-- Devuelve el mensaje de error (en vez de lanzarlo) para conservar el contador de intentos.
create or replace function public.labor_estado_cambiar(p_id bigint, p_estado text, p_comentario text, p_pin text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v public.labores_pin; l public.labores; v_nombre text; v_coment text := nullif(trim(coalesce(p_comentario, '')), '');
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if p_estado not in ('Pendiente', 'Vista por JD3', 'Observada', 'Solicitud de Corrección', 'Incompleta') then return 'Estado inválido.'; end if;
  if p_estado <> 'Vista por JD3' and v_coment is null then return 'Este estado requiere un comentario.'; end if;
  if length(coalesce(v_coment, '')) > 2000 then return 'El comentario es demasiado largo.'; end if;
  select * into l from public.labores where id = p_id for update;
  if not found then return 'La labor no existe.'; end if;
  select * into v from public.labores_pin for update;
  if not found then return 'Todavía no hay un PIN configurado. Definilo en Configuración.'; end if;
  if v.bloqueado_hasta > now() then return 'PIN bloqueado temporalmente. Intentá nuevamente más tarde.'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' or extensions.crypt(p_pin, v.pin_hash) <> v.pin_hash then
    update public.labores_pin set intentos = case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end,
      bloqueado_hasta = case when (case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end) >= 5 then now() + interval '15 minutes' else null end;
    return 'PIN incorrecto.';
  end if;
  update public.labores_pin set intentos = 0, bloqueado_hasta = null;
  select name into v_nombre from public.profiles where id = public.eff_uid();
  update public.labores set estado = p_estado, estado_en = now() where id = p_id;
  insert into public.labor_historial (labor_id, tipo, estado, comentario, usuario_id, usuario)
  values (p_id, 'estado', p_estado, v_coment, public.eff_uid(), coalesce(v_nombre, 'Distrito'));
  insert into public.notifications (user_id, type, title, body, url)
  select u, 'info', 'Estado de tu labor: ' || p_estado, l.motivo || coalesce(' - ' || v_coment, ''), '/labores?labor=' || p_id
  from (select l.user_id as u union select li.user_id from public.labor_inspectores li where li.labor_id = p_id) s;
  return null;
end $$;

revoke all on function public.labor_pin_configurado(), public.labor_pin_guardar(text, text), public.labor_estado_cambiar(bigint, text, text, text) from anon, public;
grant execute on function public.labor_pin_configurado(), public.labor_pin_guardar(text, text), public.labor_estado_cambiar(bigint, text, text, text) to authenticated;

-- Al editar el inspector, la labor vuelve a Pendiente y queda registrado.
create or replace function public.labor_guardar(p_id bigint, p_fecha date, p_lugar bigint, p_tipo bigint, p_dimension bigint, p_motivo text, p_evento bigint,
  p_acuerdos text default null, p_equipo boolean default false, p_participantes uuid[] default '{}') returns bigint
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public.eff_uid(); v_id bigint; v_nombre text; v_evento text;
begin
  if public.app_role() is distinct from 'areal' then raise exception 'Sin permiso'; end if;
  if p_fecha is null then raise exception 'Elegí la fecha'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 or length(trim(p_motivo)) > 1000 then raise exception 'Completá el motivo'; end if;
  if length(coalesce(p_acuerdos, '')) > 5000 then raise exception 'Los acuerdos son demasiado largos'; end if;
  perform public._labor_cat(p_lugar, 'labor_lugar'); perform public._labor_cat(p_tipo, 'labor_tipo');
  perform public._labor_cat(p_dimension, 'labor_dimension'); perform public._labor_cat(p_evento, 'labor_evento');
  select name into v_nombre from public.profiles where id = v_uid;
  if p_id is null then
    insert into public.labores (user_id, autor, fecha, lugar_id, tipo_id, dimension_id, evento_id, motivo, acuerdos, equipo)
    values (v_uid, v_nombre, p_fecha, p_lugar, p_tipo, p_dimension, p_evento, trim(p_motivo), nullif(trim(p_acuerdos), ''), coalesce(p_equipo, false))
    returning id into v_id;
    select nombre into v_evento from public.catalogos where id = p_evento;
    insert into public.notifications (user_id, type, title, body, url)
    select p.id, 'info', 'Nueva labor de inspector', v_nombre || ': ' || v_evento || ' - ' || trim(p_motivo), '/labores-distrito?labor=' || v_id
    from public.profiles p where p.role = 'distrital' and p.active;
  else
    if not exists (select 1 from public.labores where id = p_id and user_id = v_uid) then raise exception 'Solo el autor puede editar la labor'; end if;
    update public.labores set fecha = p_fecha, lugar_id = p_lugar, tipo_id = p_tipo, dimension_id = p_dimension, evento_id = p_evento,
      motivo = trim(p_motivo), acuerdos = nullif(trim(p_acuerdos), ''), equipo = coalesce(p_equipo, false), updated_at = now(),
      estado = 'Pendiente', estado_en = now()
    where id = p_id;
    v_id := p_id;
    insert into public.labor_historial (labor_id, tipo, estado, comentario, usuario_id, usuario)
    values (v_id, 'edicion', 'Pendiente', 'El inspector editó la labor.', v_uid, coalesce(v_nombre, 'Inspector'));
  end if;
  delete from public.labor_inspectores where labor_id = v_id;
  if coalesce(p_equipo, false) then
    insert into public.labor_inspectores (labor_id, user_id, nombre)
    select v_id, i.user_id, coalesce(nullif(trim(p.name), ''), i.nombre, i.cuil)
    from public.inspectores i join public.profiles p on p.id = i.user_id
    where i.user_id = any (coalesce(p_participantes, '{}')) and i.user_id <> v_uid and i.activo and p.active;
  end if;
  return v_id;
end $$;
