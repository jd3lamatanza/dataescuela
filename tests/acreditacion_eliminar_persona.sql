-- Ejecutar dentro de una transacción revertida.
do $$
declare
  ev uuid; distrital uuid; areal uuid; esc bigint; persona bigint; en_curso bigint;
  respuesta text; rechazo boolean := false;
begin
  select id into distrital from public.profiles where role = 'distrital' and active limit 1;
  select id into areal from public.profiles where role = 'areal' and active limit 1;
  select id into esc from public.escuelas order by id limit 1;
  if distrital is null or areal is null or esc is null then raise exception 'Faltan datos de prueba'; end if;
  if has_function_privilege('anon', 'public.acreditacion_persona_eliminar(uuid,bigint,text)', 'EXECUTE') then
    raise exception 'Función accesible a anónimos';
  end if;
  insert into public.acreditacion_eventos(nombre,lugar,fecha,hora_inicio,hora_fin,descripcion,estado)
    values ('Evento ficticio','Lugar ficticio','2099-01-01','10:00','11:00','Prueba','finalizado') returning id into ev;
  insert into public.acreditacion_personas(evento_id,nombre,dni,cargo,escuela_id,email)
    values (ev,'Persona para eliminar','99999888','Docente',esc,'prueba@abc.gob.ar') returning id into persona;
  insert into public.acreditacion_escuelas_adicionales(persona_id,orden,cargo,escuela_id)
    values (persona,2,'Directora',esc);
  insert into public.acreditacion_personas(evento_id,nombre,dni,cargo,escuela_id,email,envio_estado,envio_token,envio_iniciado_en)
    values (ev,'Persona con envío','99999889','Docente',esc,'prueba@abc.gob.ar','enviando',gen_random_uuid(),now()) returning id into en_curso;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', distrital::text, true);
  insert into public.labores_pin(id,pin_hash,intentos,bloqueado_hasta)
    values (true,extensions.crypt('2468',extensions.gen_salt('bf')),0,null)
    on conflict (id) do update set pin_hash=excluded.pin_hash,intentos=0,bloqueado_hasta=null
    where public.labores_pin.id=true;
  respuesta := public.acreditacion_persona_eliminar(ev,persona,'0000');
  if respuesta <> 'PIN incorrecto.' or not exists (select 1 from public.acreditacion_personas where id=persona) then
    raise exception 'El PIN incorrecto eliminó el acreditado o no fue rechazado';
  end if;
  respuesta := public.acreditacion_persona_eliminar(ev,persona,'2468');
  if respuesta is not null or exists (select 1 from public.acreditacion_personas where id=persona)
    or exists (select 1 from public.acreditacion_escuelas_adicionales where persona_id=persona) then
    raise exception 'El PIN válido no eliminó solo al acreditado y sus escuelas';
  end if;
  if not exists (select 1 from public.acreditacion_personas where id=en_curso) then raise exception 'Se alteró otro acreditado'; end if;
  rechazo := false;
  begin perform public.acreditacion_persona_eliminar(ev,en_curso,'2468');
  exception when raise_exception then
    if sqlerrm <> 'No se puede eliminar mientras se envía la constancia' then raise; end if;
    rechazo := true;
  end;
  if not rechazo then raise exception 'Se permitió eliminar durante el envío'; end if;
  perform set_config('request.jwt.claim.sub', areal::text, true);
  rechazo := false;
  begin perform public.acreditacion_persona_eliminar(ev,en_curso,'2468');
  exception when raise_exception then
    if sqlerrm <> 'Sin permiso' then raise; end if;
    rechazo := true;
  end;
  if not rechazo then raise exception 'El rol areal pudo eliminar acreditados'; end if;
end $$;
select 'ok acreditacion_persona_eliminar';
