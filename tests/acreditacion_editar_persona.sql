-- Ejecutar dentro de una transacción revertida.
do $$
declare
  ev uuid; otro uuid; d uuid; a uuid; esc bigint; p bigint; duplicado bigint;
  escuelas jsonb; externas jsonb; rechazo boolean; token uuid := gen_random_uuid();
begin
  select id into d from public.profiles where role = 'distrital' and active limit 1;
  select id into a from public.profiles where role = 'areal' and active limit 1;
  select id into esc from public.escuelas order by id limit 1;
  if d is null or a is null or esc is null then raise exception 'Faltan datos de prueba'; end if;
  if has_function_privilege('anon', 'public.acreditacion_editar_persona(uuid,bigint,text,text,jsonb,text)', 'EXECUTE') then raise exception 'Función accesible a anónimos'; end if;
  insert into public.acreditacion_eventos(nombre,lugar,fecha,hora_inicio,hora_fin,descripcion,estado)
    values ('Evento ficticio','Lugar ficticio','2099-01-01','10:00','11:00','Prueba','finalizado') returning id into ev;
  insert into public.acreditacion_eventos(nombre,lugar,fecha,hora_inicio,hora_fin,descripcion)
    values ('Otro evento','Lugar ficticio','2099-01-01','10:00','11:00','Prueba') returning id into otro;
  insert into public.acreditacion_personas(evento_id,nombre,dni,cargo,escuela_id,email)
    values (ev,'Persona Inicial','99999888','Docente',esc,'prueba@abc.gob.ar') returning id into p;
  insert into public.acreditacion_personas(evento_id,nombre,dni,cargo,escuela_id,email)
    values (ev,'Persona Duplicada','99999889','Docente',esc,'prueba@abc.gob.ar') returning id into duplicado;
  escuelas := jsonb_build_array(jsonb_build_object('cargo','Docente','escuela_id',esc,'escuela_externa',null));
  externas := jsonb_build_array(
    jsonb_build_object('cargo','Directora','escuela_id',null,'escuela_externa','Escuela externa'),
    jsonb_build_object('cargo','Secretaria','escuela_id',esc,'escuela_externa',null));
  perform set_config('request.jwt.claim.sub', a::text, true);
  rechazo := false;
  begin perform public.acreditacion_editar_persona(ev,p,'Persona Inicial','99999888',escuelas,'prueba@abc.gob.ar');
  exception when raise_exception then if sqlerrm <> 'Sin permiso' then raise; end if; rechazo := true; end;
  if not rechazo then raise exception 'Areal pudo editar'; end if;
  perform set_config('request.jwt.claim.sub', d::text, true);
  rechazo := false;
  begin perform public.acreditacion_editar_persona(otro,p,'Persona Inicial','99999888',escuelas,'prueba@abc.gob.ar');
  exception when raise_exception then if sqlerrm <> 'Acreditado inexistente en este evento' then raise; end if; rechazo := true; end;
  if not rechazo then raise exception 'Se editó persona de otro evento'; end if;
  perform public.acreditacion_editar_persona(ev,p,'Persona Corregida','99999887',externas,'NUEVO@ABC.GOB.AR');
  if not exists (select 1 from public.acreditacion_personas where id=p and nombre='Persona Corregida' and dni='99999887'
      and escuela_externa='Escuela externa' and email='nuevo@abc.gob.ar' and cargos_busqueda='Directora Secretaria')
    or not exists (select 1 from public.acreditacion_escuelas_adicionales where persona_id=p and orden=2 and escuela_id=esc and cargo='Secretaria') then
    raise exception 'No se guardaron correctamente los datos y escuelas';
  end if;
  rechazo := false;
  begin perform public.acreditacion_editar_persona(ev,p,'Persona Corregida','99999889',externas,'nuevo@abc.gob.ar');
  exception when raise_exception then if sqlerrm <> 'El DNI ya se encuentra acreditado en este evento' then raise; end if; rechazo := true; end;
  if not rechazo or not exists (select 1 from public.acreditacion_personas where id=p and dni='99999887') then raise exception 'DNI duplicado o modificación parcial'; end if;
  rechazo := false;
  begin perform public.acreditacion_editar_persona(ev,p,'Persona Corregida','99999887','[]','nuevo@abc.gob.ar');
  exception when raise_exception then rechazo := true; end;
  if not rechazo then raise exception 'Se aceptó lista vacía'; end if;
  rechazo := false;
  begin perform public.acreditacion_editar_persona(ev,p,'Persona Corregida','99999887',externas,'no-es-correo');
  exception when raise_exception then rechazo := true; end;
  if not rechazo then raise exception 'Se aceptó correo inválido'; end if;
  rechazo := false;
  begin perform public.acreditacion_editar_persona(ev,p,'Persona Corregida','99999887',
    jsonb_build_array(jsonb_build_object('cargo','Docente','escuela_id',9999999999999999,'escuela_externa',null)), 'nuevo@abc.gob.ar');
  exception when raise_exception then rechazo := true; end;
  if not rechazo then raise exception 'Se aceptó escuela inexistente'; end if;
  update public.acreditacion_personas set envio_estado='enviado', constancia_enviada_en=now() where id=p;
  perform public.acreditacion_editar_persona(ev,p,'Persona Corregida','99999887',externas,'nuevo@abc.gob.ar');
  if not exists (select 1 from public.acreditacion_personas where id=p and envio_estado='enviado' and constancia_enviada_en is not null) then raise exception 'Guardar sin cambios reinició el envío'; end if;
  perform public.acreditacion_editar_persona(ev,p,'Persona Modificada','99999887',externas,'nuevo@abc.gob.ar');
  if not exists (select 1 from public.acreditacion_personas where id=p and envio_estado='pendiente' and constancia_enviada_en is null) then raise exception 'No quedó pendiente la constancia corregida'; end if;
  update public.acreditacion_personas set envio_estado='enviando', envio_token=token, envio_iniciado_en=now() where id=p;
  rechazo := false;
  begin perform public.acreditacion_editar_persona(ev,p,'No permitido','99999887',escuelas,'nuevo@abc.gob.ar');
  exception when raise_exception then if sqlerrm <> 'No se puede editar mientras hay un envío de constancia en curso' then raise; end if; rechazo := true; end;
  if not rechazo then raise exception 'Se editó durante el envío'; end if;
  update public.acreditacion_personas set envio_estado='incierto' where id=p;
  perform public.acreditacion_editar_persona(ev,p,'Persona Incierta','99999887',escuelas,'nuevo@abc.gob.ar');
  if not exists (select 1 from public.acreditacion_personas where id=p and envio_estado='incierto' and envio_token=token and nombre='Persona Incierta') then raise exception 'Se perdió el estado incierto'; end if;
  if exists (select 1 from public.acreditacion_escuelas_adicionales where persona_id=p)
    or not exists (select 1 from public.acreditacion_personas where id=p and escuela_id=esc and escuela_externa is null and cargos_busqueda='Docente') then
    raise exception 'No se actualizaron las escuelas ni los cargos de búsqueda';
  end if;
end $$;
select 'ok acreditacion_editar_persona';
