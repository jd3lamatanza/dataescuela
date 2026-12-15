-- La tabla contiene una sola fila, identificada por id = true.
create or replace function public.labor_pin_guardar(p_nuevo text, p_anterior text default null) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v public.labores_pin;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  if p_nuevo is null or p_nuevo !~ '^[0-9]{4,8}$' then return 'El PIN debe tener entre 4 y 8 números.'; end if;
  select * into v from public.labores_pin where id = true for update;
  if found then
    if v.bloqueado_hasta > now() then return 'PIN bloqueado temporalmente. Intentá nuevamente más tarde.'; end if;
    if p_anterior is null or extensions.crypt(p_anterior, v.pin_hash) <> v.pin_hash then
      update public.labores_pin set intentos = case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end,
        bloqueado_hasta = case when (case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end) >= 5 then now() + interval '15 minutes' else null end
      where id = true;
      return 'El PIN actual es incorrecto.';
    end if;
    update public.labores_pin set pin_hash = extensions.crypt(p_nuevo, extensions.gen_salt('bf')), intentos = 0, bloqueado_hasta = null, actualizado_en = now()
    where id = true;
  else
    insert into public.labores_pin (pin_hash) values (extensions.crypt(p_nuevo, extensions.gen_salt('bf')));
  end if;
  return null;
end $$;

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
  select * into v from public.labores_pin where id = true for update;
  if not found then return 'Todavía no hay un PIN configurado. Definilo en Configuración.'; end if;
  if v.bloqueado_hasta > now() then return 'PIN bloqueado temporalmente. Intentá nuevamente más tarde.'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' or extensions.crypt(p_pin, v.pin_hash) <> v.pin_hash then
    update public.labores_pin set intentos = case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end,
      bloqueado_hasta = case when (case when bloqueado_hasta is not null and bloqueado_hasta <= now() then 1 else intentos + 1 end) >= 5 then now() + interval '15 minutes' else null end
    where id = true;
    return 'PIN incorrecto.';
  end if;
  update public.labores_pin set intentos = 0, bloqueado_hasta = null where id = true;
  select name into v_nombre from public.profiles where id = public.eff_uid();
  update public.labores set estado = p_estado, estado_en = now() where id = p_id;
  insert into public.labor_historial (labor_id, tipo, estado, comentario, usuario_id, usuario)
  values (p_id, 'estado', p_estado, v_coment, public.eff_uid(), coalesce(v_nombre, 'Distrito'));
  insert into public.notifications (user_id, type, title, body, url)
  select u, 'info', 'Estado de tu labor: ' || p_estado, l.motivo || coalesce(' - ' || v_coment, ''), '/labores?labor=' || p_id
  from (select l.user_id as u union select li.user_id from public.labor_inspectores li where li.labor_id = p_id) s;
  return null;
end $$;
