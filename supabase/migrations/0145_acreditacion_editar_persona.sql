create function public.acreditacion_editar_persona(
  p_evento uuid, p_persona bigint, p_nombre text, p_dni text, p_escuelas jsonb, p_email text
) returns void language plpgsql security definer set search_path = public as $$
declare
  actual public.acreditacion_personas%rowtype;
  item jsonb; primera jsonb; escuela bigint; indice integer := 0;
  anteriores jsonb; nuevas jsonb := '[]'::jsonb;
begin
  if public.app_role() is distinct from 'distrital' then raise exception 'Sin permiso'; end if;
  perform 1 from public.acreditacion_eventos where id = p_evento for update;
  if not found then raise exception 'Evento inexistente'; end if;
  select * into actual from public.acreditacion_personas where id = p_persona and evento_id = p_evento for update;
  if not found then raise exception 'Acreditado inexistente en este evento'; end if;
  if actual.envio_estado = 'enviando' then raise exception 'No se puede editar mientras hay un envío de constancia en curso'; end if;
  if length(btrim(coalesce(p_nombre, ''))) not between 3 and 200
    or coalesce(p_dni, '') !~ '^[0-9]{7,8}$'
    or length(coalesce(p_email, '')) > 254
    or btrim(coalesce(p_email, '')) !~* '^[a-z0-9._%+-]+@abc[.]gob[.]ar$' then
    raise exception 'Datos del acreditado inválidos';
  end if;
  if jsonb_typeof(p_escuelas) is distinct from 'array' then raise exception 'Lista de escuelas inválida'; end if;
  if jsonb_array_length(p_escuelas) not between 1 and 4 then raise exception 'Indicá entre una y cuatro escuelas'; end if;
  for item in select value from jsonb_array_elements(p_escuelas) loop
    if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'cargo') is distinct from 'string'
      or length(btrim(item->>'cargo')) not between 2 and 200 then raise exception 'Cargo inválido'; end if;
    if jsonb_typeof(item->'escuela_id') = 'number' then
      if item->>'escuela_id' !~ '^[1-9][0-9]{0,15}$' or jsonb_typeof(item->'escuela_externa') is distinct from 'null' then
        raise exception 'Escuela inválida';
      end if;
      escuela := (item->>'escuela_id')::bigint;
      if not exists (select 1 from public.escuelas where id = escuela) then raise exception 'Escuela inexistente'; end if;
      nuevas := nuevas || jsonb_build_array(jsonb_build_object('cargo', btrim(item->>'cargo'), 'escuela_id', escuela, 'escuela_externa', null));
    elsif jsonb_typeof(item->'escuela_id') = 'null' then
      if jsonb_typeof(item->'escuela_externa') is distinct from 'string'
        or length(btrim(item->>'escuela_externa')) not between 2 and 200 then raise exception 'Escuela externa inválida'; end if;
      nuevas := nuevas || jsonb_build_array(jsonb_build_object('cargo', btrim(item->>'cargo'), 'escuela_id', null, 'escuela_externa', btrim(item->>'escuela_externa')));
    else raise exception 'Escuela inválida';
    end if;
  end loop;
  select jsonb_build_array(jsonb_build_object('cargo', actual.cargo, 'escuela_id', actual.escuela_id, 'escuela_externa', actual.escuela_externa))
    || coalesce(jsonb_agg(jsonb_build_object('cargo', a.cargo, 'escuela_id', a.escuela_id, 'escuela_externa', a.escuela_externa) order by a.orden)
      filter (where a.persona_id is not null), '[]'::jsonb)
    into anteriores from public.acreditacion_escuelas_adicionales a where a.persona_id = p_persona;
  if actual.nombre = btrim(p_nombre) and actual.dni = p_dni and actual.email = lower(btrim(p_email)) and anteriores = nuevas then return; end if;
  primera := nuevas->0;
  begin
    update public.acreditacion_personas set nombre = btrim(p_nombre), dni = p_dni,
      email = lower(btrim(p_email)), cargo = primera->>'cargo', escuela_id = (primera->>'escuela_id')::bigint,
      escuela_externa = primera->>'escuela_externa',
      envio_estado = case when actual.envio_estado = 'enviado' then 'pendiente' else actual.envio_estado end,
      constancia_enviada_en = case when actual.envio_estado = 'enviado' then null else actual.constancia_enviada_en end
    where id = p_persona and evento_id = p_evento;
  exception when unique_violation then raise exception 'El DNI ya se encuentra acreditado en este evento';
  end;
  delete from public.acreditacion_escuelas_adicionales where persona_id = p_persona;
  for item in select value from jsonb_array_elements(nuevas) loop
    indice := indice + 1;
    if indice > 1 then
      insert into public.acreditacion_escuelas_adicionales(persona_id, orden, cargo, escuela_id, escuela_externa)
      values (p_persona, indice, item->>'cargo', (item->>'escuela_id')::bigint, item->>'escuela_externa');
    end if;
  end loop;
end $$;
revoke all on function public.acreditacion_editar_persona(uuid, bigint, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.acreditacion_editar_persona(uuid, bigint, text, text, jsonb, text) to authenticated;
