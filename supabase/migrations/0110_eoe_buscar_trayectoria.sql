-- Buscar trayectoria, accesos de lectura entre escuelas, vínculos familiares y ficha de datos del legajo.
-- Ninguna tabla es legible por clientes: todo pasa por RPC que validan rol, escuela y PIN.

alter table public.eoe_legajo_auditoria add column detalle text;

create table public.eoe_legajo_ficha (
  legajo_id uuid primary key references public.eoe_legajos(id) on delete cascade,
  fecha_nacimiento date,
  nacionalidad text check (nacionalidad in ('Argentino', 'Extranjero')),
  lugar_nacimiento text check (length(lugar_nacimiento) <= 200),
  genero text check (length(genero) <= 100),
  domicilio text check (length(domicilio) <= 300),
  telefono text check (length(telefono) <= 40),
  email text check (length(email) <= 200),
  condicion_escolar text check (condicion_escolar in ('Vinculado', 'En Riesgo de Desvinculación', 'Desvinculado')),
  tiene_ppi boolean not null default false,
  matricula_compartida boolean not null default false,
  perimetral boolean not null default false,
  perimetral_vencimiento date,
  perimetral_autorizados text check (length(perimetral_autorizados) <= 500),
  servicio_local boolean not null default false,
  judicializado boolean not null default false,
  actualizado_en timestamptz not null default now(),
  check (perimetral or (perimetral_vencimiento is null and perimetral_autorizados is null))
);

create table public.eoe_legajo_permisos (
  id uuid primary key default gen_random_uuid(),
  legajo_id uuid not null references public.eoe_legajos(id) on delete cascade,
  escuela_id bigint not null references public.escuelas(id),
  solicitud_id uuid,
  concedido_en timestamptz not null default now(),
  concedido_por text,
  revocado_en timestamptz,
  revocado_por text
);
create unique index eoe_legajo_permiso_activo on public.eoe_legajo_permisos(legajo_id, escuela_id) where revocado_en is null;
create index eoe_legajo_permiso_escuela on public.eoe_legajo_permisos(escuela_id) where revocado_en is null;

create table public.eoe_trayectoria_solicitudes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('lectura', 'grupo_familiar')),
  legajo_id uuid not null references public.eoe_legajos(id) on delete cascade,
  escuela_host_id bigint not null references public.escuelas(id),
  escuela_solicitante_id bigint not null references public.escuelas(id),
  solicitante uuid not null references public.profiles(id),
  legajo_propio_id uuid references public.eoe_legajos(id) on delete cascade,
  detalle text check (length(detalle) <= 1000),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aceptada', 'rechazada', 'cancelada')),
  respuesta text check (length(respuesta) <= 1000),
  creado_en timestamptz not null default now(),
  resuelto_en timestamptz,
  resuelto_por text,
  check ((tipo = 'grupo_familiar') = (legajo_propio_id is not null)),
  check (escuela_host_id <> escuela_solicitante_id)
);
create unique index eoe_trayectoria_solicitud_pendiente
  on public.eoe_trayectoria_solicitudes(legajo_id, escuela_solicitante_id, tipo, coalesce(legajo_propio_id, legajo_id)) where estado = 'pendiente';
create index eoe_trayectoria_solicitud_host on public.eoe_trayectoria_solicitudes(escuela_host_id, creado_en desc);
create index eoe_trayectoria_solicitud_solicitante on public.eoe_trayectoria_solicitudes(escuela_solicitante_id, creado_en desc);

create table public.eoe_legajo_vinculos (
  id uuid primary key default gen_random_uuid(),
  legajo_id uuid not null references public.eoe_legajos(id) on delete cascade,
  otro_legajo_id uuid not null references public.eoe_legajos(id) on delete cascade,
  solicitud_id uuid,
  creado_en timestamptz not null default now(),
  revocado_en timestamptz,
  revocado_por text,
  check (legajo_id <> otro_legajo_id)
);
create unique index eoe_legajo_vinculo_activo
  on public.eoe_legajo_vinculos(least(legajo_id, otro_legajo_id), greatest(legajo_id, otro_legajo_id)) where revocado_en is null;
create index eoe_legajo_vinculo_a on public.eoe_legajo_vinculos(legajo_id) where revocado_en is null;
create index eoe_legajo_vinculo_b on public.eoe_legajo_vinculos(otro_legajo_id) where revocado_en is null;

create table public.eoe_trayectoria_busquedas (
  id bigint generated always as identity primary key,
  usuario_id uuid not null,
  escuela_id bigint not null references public.escuelas(id),
  termino text not null,
  fecha timestamptz not null default now()
);
create index eoe_trayectoria_busquedas_usuario on public.eoe_trayectoria_busquedas(usuario_id, fecha desc);

alter table public.eoe_legajo_ficha enable row level security;
alter table public.eoe_legajo_permisos enable row level security;
alter table public.eoe_trayectoria_solicitudes enable row level security;
alter table public.eoe_legajo_vinculos enable row level security;
alter table public.eoe_trayectoria_busquedas enable row level security;
revoke all on public.eoe_legajo_ficha, public.eoe_legajo_permisos, public.eoe_trayectoria_solicitudes,
  public.eoe_legajo_vinculos, public.eoe_trayectoria_busquedas from public, anon, authenticated;

create function public._eoe_escuela_nombre(p_escuela bigint) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(e.nombre, ''), e.cue) from public.escuelas e where e.id = p_escuela
$$;
revoke all on function public._eoe_escuela_nombre(bigint) from public, anon, authenticated;

-- Acceso de lectura a un legajo de otra escuela: exige un permiso vigente además del PIN.
create function public._eoe_compartido_acceso_actor(p_legajo uuid, p_token text, p_usuario uuid, p_sesion uuid)
returns boolean language sql stable security definer set search_path = public, extensions, auth as $$
  select coalesce(exists (
    select 1 from public.eoe_legajo_accesos a
    join public.eoe_legajos l on l.id = a.legajo_id and l.escuela_id <> a.escuela_id
    join public.eoe_legajo_permisos pm on pm.legajo_id = l.id and pm.escuela_id = a.escuela_id and pm.revocado_en is null
    join public.escuelas e on e.id = a.escuela_id
    join public.profiles u on u.id = a.usuario_id and u.active and u.role = 'eoe' and u.cue = e.cue
    join public.equipo_orientacion q on q.id = a.integrante_id and q.activo
      and q.escuela_id = public._eoe_legajo_integrante_escuela(q.id, a.escuela_id)
    join public.eoe_pines p on p.integrante_id = q.id and p.version = a.pin_version
    join auth.sessions s on s.id = a.sesion_id and s.user_id = a.usuario_id
    where a.legajo_id = p_legajo and a.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
      and a.usuario_id = p_usuario and a.sesion_id = p_sesion and a.vence_en > now()
  ), false)
$$;
create function public._eoe_compartido_acceso(p_legajo uuid, p_token text)
returns boolean language sql stable security definer set search_path = public, auth as $$
  select coalesce(public.app_role() = 'eoe' and public.real_role() = 'eoe'
    and public._eoe_compartido_acceso_actor(p_legajo, p_token, auth.uid(), nullif(auth.jwt()->>'session_id', '')::uuid), false)
$$;
revoke all on function public._eoe_compartido_acceso_actor(uuid,text,uuid,uuid), public._eoe_compartido_acceso(uuid,text) from public, anon, authenticated;

create or replace function public._eoe_drive_permitido_actor(p_tipo text, p_referencia uuid, p_token text, p_usuario uuid, p_sesion uuid, p_escritura boolean)
returns boolean language sql stable security definer set search_path = public, auth as $$
  select case p_tipo
    when 'legajo' then public._eoe_legajo_acceso_actor(p_referencia, p_token, p_usuario, p_sesion)
      or (not p_escritura and public._eoe_compartido_acceso_actor(p_referencia, p_token, p_usuario, p_sesion))
    when 'solicitud' then exists (
      select 1 from public.eoe_legajo_solicitudes s
      join public.profiles u on u.id = p_usuario and u.active and u.role = 'eoe'
      join auth.sessions ses on ses.id = p_sesion and ses.user_id = p_usuario
      where s.id = p_referencia and (
        (s.solicitante = p_usuario and exists (select 1 from public.escuelas e where e.id = s.destino_id and e.cue = u.cue)
        )
        or (not p_escritura and s.estado = 'pendiente'
          and exists (select 1 from public.escuelas e where e.id = s.origen_id and e.cue = u.cue))
      )
    )
    else false end
$$;

-- Al transferirse un legajo se cierran los accesos y las solicitudes pendientes de la escuela anterior.
create function public._eoe_trayectoria_transferido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.eoe_legajo_permisos set revocado_en = now(), revocado_por = 'Transferencia del legajo'
    where legajo_id = new.id and revocado_en is null;
  update public.eoe_trayectoria_solicitudes set estado = 'cancelada', resuelto_en = now(), resuelto_por = 'Transferencia del legajo'
    where estado = 'pendiente' and (legajo_id = new.id or legajo_propio_id = new.id);
  update public.eoe_legajo_vinculos v set revocado_en = now(), revocado_por = 'Mismo legajo en una misma escuela'
    where v.revocado_en is null and new.id in (v.legajo_id, v.otro_legajo_id)
      and (select l.escuela_id from public.eoe_legajos l where l.id = case when v.legajo_id = new.id then v.otro_legajo_id else v.legajo_id end) = new.escuela_id;
  return new;
end $$;
revoke all on function public._eoe_trayectoria_transferido() from public, anon, authenticated;
create trigger eoe_trayectoria_transferido after update of escuela_id on public.eoe_legajos
for each row when (old.escuela_id is distinct from new.escuela_id)
execute function public._eoe_trayectoria_transferido();

create function public._eoe_trayectoria_legajo(p_legajo uuid, p_escuela bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', l.id, 'nombre', l.nombre, 'dni', l.dni, 'identificador_temporal', l.identificador_temporal,
    'escuela', public._eoe_escuela_nombre(l.escuela_id), 'propio', l.escuela_id = p_escuela,
    'con_lectura', exists (select 1 from public.eoe_legajo_permisos pm where pm.legajo_id = l.id and pm.escuela_id = p_escuela and pm.revocado_en is null),
    'lectura_pendiente', exists (select 1 from public.eoe_trayectoria_solicitudes s where s.legajo_id = l.id and s.escuela_solicitante_id = p_escuela and s.tipo = 'lectura' and s.estado = 'pendiente'),
    'familia_pendiente', exists (select 1 from public.eoe_trayectoria_solicitudes s where s.legajo_id = l.id and s.escuela_solicitante_id = p_escuela and s.tipo = 'grupo_familiar' and s.estado = 'pendiente'),
    'vinculado', exists (select 1 from public.eoe_legajo_vinculos v
      join public.eoe_legajos mio on mio.escuela_id = p_escuela and mio.id in (v.legajo_id, v.otro_legajo_id)
      where v.revocado_en is null and l.id in (v.legajo_id, v.otro_legajo_id) and mio.id <> l.id))
  from public.eoe_legajos l where l.id = p_legajo
$$;
revoke all on function public._eoe_trayectoria_legajo(uuid,bigint) from public, anon, authenticated;

create function public._eoe_texto_busqueda(p_texto text) returns text[]
language sql immutable as $$
  select coalesce(array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%'), '{}')
  from unnest(string_to_array(btrim(p_texto), ' ')) w where w <> ''
$$;
revoke all on function public._eoe_texto_busqueda(text) from public, anon, authenticated;

create function public.eoe_trayectoria_buscar(p_texto text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare escuela bigint := public._eoe_legajo_escuela(); t text := btrim(coalesce(p_texto, '')); es_dni boolean;
  patrones text[]; legajos jsonb; articulacion jsonb;
begin
  es_dni := t ~ '^[0-9]{6,9}$';
  if not es_dni and length(t) < 4 then raise exception 'Ingresá un DNI o al menos 4 letras del nombre'; end if;
  if length(t) > 100 then raise exception 'La búsqueda es demasiado larga'; end if;
  if (select count(*) from public.eoe_trayectoria_busquedas b where b.usuario_id = auth.uid() and b.fecha > now() - interval '1 minute') >= 20 then
    raise exception 'Hiciste demasiadas búsquedas. Esperá un minuto.';
  end if;
  insert into public.eoe_trayectoria_busquedas(usuario_id, escuela_id, termino) values (auth.uid(), escuela, t);
  patrones := public._eoe_texto_busqueda(t);
  select coalesce(jsonb_agg(public._eoe_trayectoria_legajo(x.id, escuela) order by x.nombre, x.id), '[]'::jsonb) into legajos
  from (select l.id, l.nombre from public.eoe_legajos l
    where (es_dni and l.dni = t) or (not es_dni and not exists (select 1 from unnest(patrones) w where l.nombre not ilike w))
    order by l.nombre, l.id limit 25) x;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'dni', g.dni, 'nombre', g.nombre, 'ciclo', g.ciclo, 'curso', g.curso,
      'origen', coalesce(public._eoe_escuela_nombre((select min(e.id) from public.escuelas e where e.clave = g.origen_clave)), g.origen_clave),
      'destino', coalesce(nullif(g.destino_clave, ''), g.destino_nombre),
      'legajo', (select public._eoe_trayectoria_legajo(l.id, escuela) from public.eoe_legajos l where l.dni = g.dni)
    ) order by g.ciclo desc, g.nombre, g.id), '[]'::jsonb) into articulacion
  from (select * from public.egresantes e
    where (es_dni and e.dni = t) or (not es_dni and not exists (select 1 from unnest(patrones) w where e.nombre not ilike w))
    order by e.ciclo desc, e.nombre, e.id limit 25) g
  where not exists (select 1 from public.eoe_legajos l where l.dni = g.dni and l.id in (select (j->>'id')::uuid from jsonb_array_elements(legajos) j));
  return jsonb_build_object('legajos', legajos, 'articulacion', articulacion);
end $$;

create function public.eoe_trayectoria_solicitar(p_legajo uuid, p_tipo text, p_detalle text, p_propio uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare escuela bigint := public._eoe_legajo_escuela(); host bigint; nueva uuid;
begin
  p_detalle := nullif(btrim(coalesce(p_detalle, '')), '');
  if p_tipo not in ('lectura', 'grupo_familiar') then raise exception 'Tipo de solicitud inválido'; end if;
  if p_detalle is not null and length(p_detalle) > 1000 then raise exception 'El detalle admite hasta 1000 caracteres'; end if;
  select escuela_id into host from public.eoe_legajos where id = p_legajo;
  if host is null or host = escuela then raise exception 'Legajo no disponible'; end if;
  if p_tipo = 'lectura' then
    p_propio := null;
    if exists (select 1 from public.eoe_legajo_permisos where legajo_id = p_legajo and escuela_id = escuela and revocado_en is null) then
      raise exception 'Tu escuela ya tiene acceso de lectura a este legajo';
    end if;
  else
    if p_propio is null or not exists (select 1 from public.eoe_legajos where id = p_propio and escuela_id = escuela) then
      raise exception 'Elegí un legajo de tu escuela para vincular';
    end if;
    if exists (select 1 from public.eoe_legajo_vinculos where revocado_en is null
      and least(legajo_id, otro_legajo_id) = least(p_legajo, p_propio) and greatest(legajo_id, otro_legajo_id) = greatest(p_legajo, p_propio)) then
      raise exception 'Los legajos ya están vinculados';
    end if;
  end if;
  insert into public.eoe_trayectoria_solicitudes(tipo, legajo_id, escuela_host_id, escuela_solicitante_id, solicitante, legajo_propio_id, detalle)
    values (p_tipo, p_legajo, host, escuela, auth.uid(), p_propio, p_detalle) returning id into nueva;
  return nueva;
exception when unique_violation then
  raise exception 'Ya enviaste una solicitud igual que está pendiente';
end $$;

create function public.eoe_trayectoria_cancelar(p_solicitud uuid) returns void
language plpgsql security definer set search_path = public as $$
declare escuela bigint := public._eoe_legajo_escuela();
begin
  update public.eoe_trayectoria_solicitudes set estado = 'cancelada', resuelto_en = now(), resuelto_por = 'Escuela solicitante'
    where id = p_solicitud and escuela_solicitante_id = escuela and estado = 'pendiente';
  if not found then raise exception 'Solicitud no disponible'; end if;
end $$;

create function public.eoe_trayectoria_solicitudes()
returns table (id uuid, tipo text, direccion text, estado text, legajo_id uuid, nombre text, dni text, identificador_temporal uuid,
  contraparte text, propio_nombre text, propio_dni text, detalle text, respuesta text, creado_en timestamptz, resuelto_en timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.tipo, case when s.escuela_host_id = public._eoe_legajo_escuela() then 'recibida' else 'enviada' end,
    s.estado, s.legajo_id, l.nombre, l.dni, l.identificador_temporal,
    public._eoe_escuela_nombre(case when s.escuela_host_id = public._eoe_legajo_escuela() then s.escuela_solicitante_id else s.escuela_host_id end),
    p.nombre, p.dni, s.detalle, s.respuesta, s.creado_en, s.resuelto_en
  from public.eoe_trayectoria_solicitudes s
  join public.eoe_legajos l on l.id = s.legajo_id
  left join public.eoe_legajos p on p.id = s.legajo_propio_id
  where s.escuela_host_id = public._eoe_legajo_escuela() or s.escuela_solicitante_id = public._eoe_legajo_escuela()
  order by (s.estado = 'pendiente') desc, s.creado_en desc, s.id
$$;

create function public.eoe_trayectoria_legajos_propios()
returns table (id uuid, nombre text, dni text, identificador_temporal uuid)
language sql stable security definer set search_path = public as $$
  select l.id, l.nombre, l.dni, l.identificador_temporal from public.eoe_legajos l
  where l.escuela_id = public._eoe_legajo_escuela() order by l.nombre, l.id
$$;

create function public.eoe_trayectoria_responder(p_solicitud uuid, p_aceptar boolean, p_respuesta text, p_integrante bigint, p_pin text)
returns text language plpgsql security definer set search_path = public as $$
declare escuela bigint := public._eoe_legajo_escuela(); s public.eoe_trayectoria_solicitudes; error_pin text; nombre text; quien text; contraparte text;
begin
  p_respuesta := nullif(btrim(coalesce(p_respuesta, '')), '');
  if p_respuesta is not null and length(p_respuesta) > 1000 then raise exception 'La respuesta admite hasta 1000 caracteres'; end if;
  select * into s from public.eoe_trayectoria_solicitudes where id = p_solicitud for update;
  if not found or s.escuela_host_id <> escuela or s.estado <> 'pendiente' then raise exception 'Solicitud no disponible'; end if;
  perform 1 from public.eoe_legajos where id = s.legajo_id and escuela_id = escuela for update;
  if not found then raise exception 'El legajo ya no pertenece a tu escuela'; end if;
  contraparte := public._eoe_escuela_nombre(s.escuela_solicitante_id);
  if p_aceptar then
    error_pin := public._eoe_pin_verificar(p_integrante, p_pin, public._eoe_legajo_integrante_escuela(p_integrante, escuela));
    if error_pin is not null then return error_pin; end if;
    select apellido_nombre into nombre from public.equipo_orientacion where id = p_integrante;
    quien := nombre;
    if s.tipo = 'lectura' then
      insert into public.eoe_legajo_permisos(legajo_id, escuela_id, solicitud_id, concedido_por)
        select s.legajo_id, s.escuela_solicitante_id, s.id, nombre
        where not exists (select 1 from public.eoe_legajo_permisos where legajo_id = s.legajo_id and escuela_id = s.escuela_solicitante_id and revocado_en is null);
    else
      if not exists (select 1 from public.eoe_legajos where id = s.legajo_propio_id and escuela_id = s.escuela_solicitante_id) then
        raise exception 'El legajo de la escuela solicitante ya no está disponible';
      end if;
      insert into public.eoe_legajo_vinculos(legajo_id, otro_legajo_id, solicitud_id)
        select s.legajo_propio_id, s.legajo_id, s.id
        where not exists (select 1 from public.eoe_legajo_vinculos where revocado_en is null
          and least(legajo_id, otro_legajo_id) = least(s.legajo_propio_id, s.legajo_id) and greatest(legajo_id, otro_legajo_id) = greatest(s.legajo_propio_id, s.legajo_id));
    end if;
  else
    quien := 'Escuela receptora';
  end if;
  update public.eoe_trayectoria_solicitudes set estado = case when p_aceptar then 'aceptada' else 'rechazada' end,
    respuesta = p_respuesta, resuelto_en = now(), resuelto_por = quien where id = s.id;
  insert into public.eoe_legajo_auditoria(legajo_id, escuela_id, accion, integrante_id, integrante_nombre, usuario_id, detalle)
    values (s.legajo_id, escuela,
      case when not p_aceptar then 'solicitud_rechazada' when s.tipo = 'lectura' then 'acceso_concedido' else 'vinculo_concedido' end,
      case when p_aceptar then p_integrante end, case when p_aceptar then nombre end, auth.uid(), contraparte);
  return null;
end $$;

create function public.eoe_trayectoria_permisos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare escuela bigint := public._eoe_legajo_escuela();
begin
  return jsonb_build_object(
    'concedidos', coalesce((select jsonb_agg(jsonb_build_object('id', pm.id, 'legajo_id', l.id, 'nombre', l.nombre, 'dni', l.dni,
        'identificador_temporal', l.identificador_temporal, 'escuela', public._eoe_escuela_nombre(pm.escuela_id),
        'concedido_en', pm.concedido_en, 'concedido_por', pm.concedido_por) order by pm.concedido_en desc)
      from public.eoe_legajo_permisos pm join public.eoe_legajos l on l.id = pm.legajo_id
      where l.escuela_id = escuela and pm.revocado_en is null), '[]'::jsonb),
    'recibidos', coalesce((select jsonb_agg(jsonb_build_object('id', pm.id, 'legajo_id', l.id, 'nombre', l.nombre, 'dni', l.dni,
        'identificador_temporal', l.identificador_temporal, 'escuela', public._eoe_escuela_nombre(l.escuela_id),
        'concedido_en', pm.concedido_en) order by pm.concedido_en desc)
      from public.eoe_legajo_permisos pm join public.eoe_legajos l on l.id = pm.legajo_id
      where pm.escuela_id = escuela and pm.revocado_en is null and l.escuela_id <> escuela), '[]'::jsonb),
    'vinculos', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'creado_en', v.creado_en,
        'propio_nombre', mio.nombre, 'propio_dni', mio.dni, 'propio_identificador', mio.identificador_temporal,
        'otro_nombre', otro.nombre, 'otro_dni', otro.dni, 'otro_identificador', otro.identificador_temporal,
        'escuela', public._eoe_escuela_nombre(otro.escuela_id)) order by v.creado_en desc)
      from public.eoe_legajo_vinculos v
      join public.eoe_legajos mio on mio.id in (v.legajo_id, v.otro_legajo_id) and mio.escuela_id = escuela
      join public.eoe_legajos otro on otro.id in (v.legajo_id, v.otro_legajo_id) and otro.id <> mio.id and otro.escuela_id <> escuela
      where v.revocado_en is null), '[]'::jsonb));
end $$;

create function public.eoe_permiso_retirar(p_permiso uuid, p_integrante bigint, p_pin text)
returns text language plpgsql security definer set search_path = public as $$
declare escuela bigint := public._eoe_legajo_escuela(); pm public.eoe_legajo_permisos; error_pin text; nombre text;
begin
  select p.* into pm from public.eoe_legajo_permisos p join public.eoe_legajos l on l.id = p.legajo_id
    where p.id = p_permiso and p.revocado_en is null and l.escuela_id = escuela for update of p;
  if not found then raise exception 'Permiso no disponible'; end if;
  error_pin := public._eoe_pin_verificar(p_integrante, p_pin, public._eoe_legajo_integrante_escuela(p_integrante, escuela));
  if error_pin is not null then return error_pin; end if;
  select apellido_nombre into nombre from public.equipo_orientacion where id = p_integrante;
  update public.eoe_legajo_permisos set revocado_en = now(), revocado_por = nombre where id = pm.id;
  delete from public.eoe_legajo_accesos where legajo_id = pm.legajo_id and escuela_id = pm.escuela_id;
  insert into public.eoe_legajo_auditoria(legajo_id, escuela_id, accion, integrante_id, integrante_nombre, usuario_id, detalle)
    values (pm.legajo_id, escuela, 'acceso_retirado', p_integrante, nombre, auth.uid(), public._eoe_escuela_nombre(pm.escuela_id));
  return null;
end $$;

create function public.eoe_vinculo_retirar(p_vinculo uuid, p_integrante bigint, p_pin text)
returns text language plpgsql security definer set search_path = public as $$
declare escuela bigint := public._eoe_legajo_escuela(); v public.eoe_legajo_vinculos; error_pin text; firmante text;
begin
  select * into v from public.eoe_legajo_vinculos where id = p_vinculo and revocado_en is null for update;
  if not found or not exists (select 1 from public.eoe_legajos where id in (v.legajo_id, v.otro_legajo_id) and escuela_id = escuela) then
    raise exception 'Vínculo no disponible';
  end if;
  error_pin := public._eoe_pin_verificar(p_integrante, p_pin, public._eoe_legajo_integrante_escuela(p_integrante, escuela));
  if error_pin is not null then return error_pin; end if;
  select apellido_nombre into firmante from public.equipo_orientacion where id = p_integrante;
  update public.eoe_legajo_vinculos set revocado_en = now(), revocado_por = firmante where id = v.id;
  insert into public.eoe_legajo_auditoria(legajo_id, escuela_id, accion, integrante_id, integrante_nombre, usuario_id, detalle)
    select l.id, l.escuela_id, 'vinculo_retirado', case when l.escuela_id = escuela then p_integrante end,
      case when l.escuela_id = escuela then firmante end, auth.uid(),
      public._eoe_escuela_nombre(case when l.escuela_id = escuela then (select o.escuela_id from public.eoe_legajos o where o.id in (v.legajo_id, v.otro_legajo_id) and o.id <> l.id) else escuela end)
    from public.eoe_legajos l where l.id in (v.legajo_id, v.otro_legajo_id);
  return null;
end $$;

create function public.eoe_vinculos_legajo(p_legajo uuid, p_token text)
returns table (id uuid, nombre text, dni text, identificador_temporal uuid, escuela_nombre text, otro_id uuid, con_lectura boolean, creado_en timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare mi_escuela bigint := public._eoe_legajo_escuela();
begin
  if not public._eoe_legajo_acceso(p_legajo, p_token) then raise exception 'Acceso vencido o no autorizado. Abrí el legajo nuevamente.'; end if;
  return query
    select v.id, o.nombre, o.dni, o.identificador_temporal, public._eoe_escuela_nombre(o.escuela_id), o.id,
      exists (select 1 from public.eoe_legajo_permisos pm where pm.legajo_id = o.id and pm.escuela_id = mi_escuela and pm.revocado_en is null), v.creado_en
    from public.eoe_legajo_vinculos v
    join public.eoe_legajos o on o.id = case when v.legajo_id = p_legajo then v.otro_legajo_id else v.legajo_id end
    where v.revocado_en is null and p_legajo in (v.legajo_id, v.otro_legajo_id) and o.escuela_id <> mi_escuela
    order by v.creado_en desc;
end $$;

create function public.eoe_compartidos_listar()
returns table (id uuid, nombre text, dni text, identificador_temporal uuid, escuela text, concedido_en timestamptz)
language sql stable security definer set search_path = public as $$
  select l.id, l.nombre, l.dni, l.identificador_temporal, public._eoe_escuela_nombre(l.escuela_id), pm.concedido_en
  from public.eoe_legajo_permisos pm join public.eoe_legajos l on l.id = pm.legajo_id
  where pm.escuela_id = public._eoe_legajo_escuela() and pm.revocado_en is null and l.escuela_id <> pm.escuela_id
  order by l.nombre, l.id
$$;

create function public.eoe_compartido_abrir(p_legajo uuid, p_integrante bigint, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions, auth as $$
declare escuela bigint := public._eoe_legajo_escuela(); error_pin text; token text; sesion uuid; nombre text; version_pin uuid; host bigint;
begin
  select s.id into sesion from auth.sessions s where s.id::text = auth.jwt()->>'session_id' and s.user_id = auth.uid();
  if sesion is null then raise exception 'La sesión ya no está disponible'; end if;
  select l.escuela_id into host from public.eoe_legajos l
    join public.eoe_legajo_permisos pm on pm.legajo_id = l.id and pm.escuela_id = escuela and pm.revocado_en is null
    where l.id = p_legajo and l.escuela_id <> escuela;
  if host is null then raise exception 'Tu escuela no tiene acceso a este legajo'; end if;
  error_pin := public._eoe_pin_verificar(p_integrante, p_pin, public._eoe_legajo_integrante_escuela(p_integrante, escuela));
  if error_pin is not null then return jsonb_build_object('error', error_pin); end if;
  select q.apellido_nombre, p.version into nombre, version_pin from public.equipo_orientacion q
    join public.eoe_pines p on p.integrante_id = q.id where q.id = p_integrante;
  token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.eoe_legajo_accesos(token_hash, legajo_id, escuela_id, usuario_id, sesion_id, integrante_id, pin_version, vence_en)
    values (encode(extensions.digest(token, 'sha256'), 'hex'), p_legajo, escuela, auth.uid(), sesion, p_integrante, version_pin, now() + interval '15 minutes');
  insert into public.eoe_legajo_auditoria(legajo_id, escuela_id, accion, integrante_id, integrante_nombre, usuario_id, detalle)
    values (p_legajo, host, 'apertura_compartida', p_integrante, nombre, auth.uid(), public._eoe_escuela_nombre(escuela));
  return jsonb_build_object('token', token);
end $$;

create function public.eoe_compartido_detalle(p_legajo uuid, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare resultado jsonb;
begin
  perform public._eoe_legajo_escuela();
  if not public._eoe_compartido_acceso(p_legajo, p_token) then raise exception 'Acceso vencido o no autorizado. Abrí el legajo nuevamente.'; end if;
  select jsonb_build_object(
    'id', l.id, 'nombre', l.nombre, 'dni', l.dni, 'identificador_temporal', l.identificador_temporal,
    'escuela', public._eoe_escuela_nombre(l.escuela_id),
    'ficha', (select to_jsonb(f) - 'legajo_id' from public.eoe_legajo_ficha f where f.legajo_id = l.id),
    'intervenciones', coalesce((select jsonb_agg(to_jsonb(i) - 'escuela_id' order by i.fecha desc, i.id desc)
      from public.eoe_legajo_intervenciones i where i.legajo_id = l.id), '[]'::jsonb)
  ) into resultado from public.eoe_legajos l where l.id = p_legajo;
  return resultado;
end $$;

create or replace function public.eoe_legajo_detalle(p_legajo uuid, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare resultado jsonb;
begin
  if not public._eoe_legajo_acceso(p_legajo, p_token) then raise exception 'Acceso vencido o no autorizado. Abrí el legajo nuevamente.'; end if;
  select jsonb_build_object(
    'id', l.id, 'nombre', l.nombre, 'dni', l.dni, 'identificador_temporal', l.identificador_temporal,
    'ficha', (select to_jsonb(f) - 'legajo_id' from public.eoe_legajo_ficha f where f.legajo_id = l.id),
    'intervenciones', coalesce((select jsonb_agg(to_jsonb(i) order by i.fecha desc, i.id desc)
      from public.eoe_legajo_intervenciones i where i.legajo_id = l.id), '[]'::jsonb),
    'auditoria', coalesce((select jsonb_agg(to_jsonb(a) order by a.id desc)
      from public.eoe_legajo_auditoria a where a.legajo_id = l.id), '[]'::jsonb)
  ) into resultado from public.eoe_legajos l where l.id = p_legajo;
  return resultado;
end $$;

create function public.eoe_legajo_ficha_guardar(p_legajo uuid, p_token text, p_datos jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare escuela bigint := public._eoe_legajo_escuela(); d jsonb := coalesce(p_datos, '{}'::jsonb);
  nacimiento date; nacionalidad text; condicion text; email text; perimetral boolean; vence date;
  texto text; limite integer;
  campos text[] := array['fecha_nacimiento','nacionalidad','lugar_nacimiento','genero','domicilio','telefono','email','condicion_escolar',
    'tiene_ppi','matricula_compartida','perimetral','perimetral_vencimiento','perimetral_autorizados','servicio_local','judicializado'];
begin
  if not public._eoe_legajo_acceso(p_legajo, p_token) then raise exception 'Acceso vencido o no autorizado. Abrí el legajo nuevamente.'; end if;
  if jsonb_typeof(d) <> 'object' or exists (select 1 from jsonb_object_keys(d) k where k <> all (campos)) then raise exception 'Datos inválidos'; end if;
  perform 1 from public.eoe_legajos where id = p_legajo and escuela_id = escuela for update;
  if not found then raise exception 'Legajo no disponible'; end if;
  begin
    nacimiento := nullif(d->>'fecha_nacimiento', '')::date;
    vence := nullif(d->>'perimetral_vencimiento', '')::date;
  exception when others then raise exception 'Fecha inválida'; end;
  if nacimiento is not null and (nacimiento > current_date or nacimiento < date '1900-01-01') then raise exception 'Fecha de nacimiento inválida'; end if;
  nacionalidad := nullif(d->>'nacionalidad', '');
  condicion := nullif(d->>'condicion_escolar', '');
  if nacionalidad is not null and nacionalidad not in ('Argentino', 'Extranjero') then raise exception 'Nacionalidad inválida'; end if;
  if condicion is not null and condicion not in ('Vinculado', 'En Riesgo de Desvinculación', 'Desvinculado') then raise exception 'Condición escolar inválida'; end if;
  email := nullif(btrim(coalesce(d->>'email', '')), '');
  if email is not null and email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email inválido'; end if;
  foreach texto in array array['lugar_nacimiento','genero','domicilio','telefono','perimetral_autorizados'] loop
    limite := case texto when 'domicilio' then 300 when 'perimetral_autorizados' then 500 when 'telefono' then 40 when 'genero' then 100 else 200 end;
    if length(coalesce(d->>texto, '')) > limite then
      raise exception 'El texto de % es demasiado largo', replace(texto, '_', ' ');
    end if;
  end loop;
  perimetral := coalesce((d->>'perimetral')::boolean, false);
  insert into public.eoe_legajo_ficha(legajo_id, fecha_nacimiento, nacionalidad, lugar_nacimiento, genero, domicilio, telefono, email,
    condicion_escolar, tiene_ppi, matricula_compartida, perimetral, perimetral_vencimiento, perimetral_autorizados, servicio_local, judicializado)
  values (p_legajo, nacimiento, nacionalidad, nullif(btrim(coalesce(d->>'lugar_nacimiento', '')), ''), nullif(btrim(coalesce(d->>'genero', '')), ''),
    nullif(btrim(coalesce(d->>'domicilio', '')), ''), nullif(btrim(coalesce(d->>'telefono', '')), ''), email, condicion,
    coalesce((d->>'tiene_ppi')::boolean, false), coalesce((d->>'matricula_compartida')::boolean, false), perimetral,
    case when perimetral then vence end, case when perimetral then nullif(btrim(coalesce(d->>'perimetral_autorizados', '')), '') end,
    coalesce((d->>'servicio_local')::boolean, false), coalesce((d->>'judicializado')::boolean, false))
  on conflict (legajo_id) do update set fecha_nacimiento = excluded.fecha_nacimiento, nacionalidad = excluded.nacionalidad,
    lugar_nacimiento = excluded.lugar_nacimiento, genero = excluded.genero, domicilio = excluded.domicilio, telefono = excluded.telefono,
    email = excluded.email, condicion_escolar = excluded.condicion_escolar, tiene_ppi = excluded.tiene_ppi,
    matricula_compartida = excluded.matricula_compartida, perimetral = excluded.perimetral,
    perimetral_vencimiento = excluded.perimetral_vencimiento, perimetral_autorizados = excluded.perimetral_autorizados,
    servicio_local = excluded.servicio_local, judicializado = excluded.judicializado, actualizado_en = now();
  insert into public.eoe_legajo_auditoria(legajo_id, escuela_id, accion, usuario_id) values (p_legajo, escuela, 'ficha', auth.uid());
end $$;

revoke all on function public.eoe_trayectoria_buscar(text), public.eoe_trayectoria_solicitar(uuid,text,text,uuid),
  public.eoe_trayectoria_cancelar(uuid), public.eoe_trayectoria_solicitudes(), public.eoe_trayectoria_legajos_propios(),
  public.eoe_trayectoria_responder(uuid,boolean,text,bigint,text), public.eoe_trayectoria_permisos(),
  public.eoe_permiso_retirar(uuid,bigint,text), public.eoe_vinculo_retirar(uuid,bigint,text), public.eoe_vinculos_legajo(uuid,text),
  public.eoe_compartidos_listar(), public.eoe_compartido_abrir(uuid,bigint,text), public.eoe_compartido_detalle(uuid,text),
  public.eoe_legajo_detalle(uuid,text), public.eoe_legajo_ficha_guardar(uuid,text,jsonb) from public, anon;
grant execute on function public.eoe_trayectoria_buscar(text), public.eoe_trayectoria_solicitar(uuid,text,text,uuid),
  public.eoe_trayectoria_cancelar(uuid), public.eoe_trayectoria_solicitudes(), public.eoe_trayectoria_legajos_propios(),
  public.eoe_trayectoria_responder(uuid,boolean,text,bigint,text), public.eoe_trayectoria_permisos(),
  public.eoe_permiso_retirar(uuid,bigint,text), public.eoe_vinculo_retirar(uuid,bigint,text), public.eoe_vinculos_legajo(uuid,text),
  public.eoe_compartidos_listar(), public.eoe_compartido_abrir(uuid,bigint,text), public.eoe_compartido_detalle(uuid,text),
  public.eoe_legajo_detalle(uuid,text), public.eoe_legajo_ficha_guardar(uuid,text,jsonb) to authenticated;
