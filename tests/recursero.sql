-- Ejecutar después de 0112 dentro de una transacción revertida.
create temporary table recursero_test (uids uuid[]);
grant select on recursero_test to authenticated;

do $$
declare ids uuid[] := '{}'; u uuid; i int; roles text[] := array['escolar','eav','eoe','areal','distrital','regional','escolar','escolar','escolar','escolar','escolar','admin'];
begin
  for i in 1..12 loop
    u := gen_random_uuid();
    perform public._crear_auth(u, u::text || '@example.invalid', 'clave-uno-1234');
    insert into public.profiles(id, login, name, role, cue) values (u, 'rc-' || u::text, 'Usuario ' || i, roles[i], case when roles[i] in ('escolar','eav','eoe') then 'rc' || i || substr(u::text, 1, 6) end);
    ids := ids || u;
  end loop;
  insert into recursero_test values (ids);
end $$;

set local role authenticated;
do $$
declare ids uuid[]; cat bigint; rid bigint; rid2 bigint; cid bigint; r record; borrado boolean; i int;
begin
  select uids into ids from recursero_test;
  if has_table_privilege('authenticated', 'public.recursos', 'select') then raise exception 'Tabla expuesta'; end if;
  perform set_config('request.jwt.claim.sub', ids[2]::text, true);
  select id into cat from public.recurso_categorias_listar() where nombre = 'Comedor';
  if (select count(*) from public.recurso_categorias_listar()) <> 25 then raise exception 'Categorías'; end if;
  rid := public.recurso_guardar(null, 'Comedor Esperanza', cat, 'Av. Test 123', -34.7, -58.6, '123', 'a@b.com', 'Ana');
  begin perform public.recurso_guardar(null, 'Sin mapa', cat, 'Calle 1', null, null, '', '', ''); raise exception 'Sin ubicación';
  exception when others then if sqlerrm not like '%mapa%' then raise; end if; end;
  begin perform public.recurso_guardar(null, 'Mail malo', cat, 'Calle 1', -34.7, -58.6, '', 'x', ''); raise exception 'Mail';
  exception when others then if sqlerrm not like '%correo%' then raise; end if; end;

  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  select * into r from public.recursos_listar() where id = rid;
  if r.cargado_por not like '%(Escuela de Verano)' or r.editable then raise exception 'Autoría o edición: % %', r.cargado_por, r.editable; end if;
  perform public.recurso_valorar(rid, 5);
  perform set_config('request.jwt.claim.sub', ids[3]::text, true);
  perform public.recurso_valorar(rid, 2);
  begin perform public.recurso_valorar(rid, 6); raise exception 'Estrellas';
  exception when others then if sqlerrm not like '%1 a 5%' then raise; end if; end;
  select * into r from public.recursos_listar() where id = rid;
  if r.promedio <> 3.5 or r.valoraciones <> 2 or r.mi_valoracion <> 2 then raise exception 'Promedio %', r.promedio; end if;
  begin perform public.recurso_guardar(rid, 'Hackeado', cat, 'Calle 1', -34.7, -58.6, '', '', ''); raise exception 'Edición ajena';
  exception when others then if sqlerrm not like '%no encontrado%' then raise; end if; end;
  begin perform public.recurso_eliminar(rid); raise exception 'Borrado ajeno';
  exception when others then if sqlerrm not like '%no encontrado%' then raise; end if; end;

  rid2 := public.recurso_guardar(null, 'Con obs', cat, 'Calle 9', -34.7, -58.6, '', '', '', 'Abre de lunes a viernes');
  if (select observaciones from public.recursos_listar() where id = rid2) <> 'Abre de lunes a viernes' then raise exception 'Observaciones'; end if;
  perform public.recurso_comentar(rid2, 'Muy buena atención');
  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  perform public.recurso_comentar(rid2, 'Coincido');
  begin perform public.recurso_comentar(rid2, '   '); raise exception 'Vacío';
  exception when others then if sqlerrm not like '%comentario%' then raise; end if; end;
  if (select comentarios from public.recursos_listar() where id = rid2) <> 2 then raise exception 'Conteo de comentarios'; end if;
  select id into cid from public.recurso_comentarios_listar(rid2) where eliminable;
  if (select count(*) from public.recurso_comentarios_listar(rid2) where eliminable) <> 1 then raise exception 'Solo el propio es eliminable'; end if;
  perform public.recurso_comentario_eliminar(cid);
  begin perform public.recurso_comentario_eliminar(cid); raise exception 'Doble borrado';
  exception when others then if sqlerrm not like '%no encontrado%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', ids[3]::text, true);

  -- 9 reportes distintos no eliminan; el reporte repetido no suma; el décimo elimina
  for i in 3..11 loop
    perform set_config('request.jwt.claim.sub', ids[i]::text, true);
    if public.recurso_reportar(rid) then raise exception 'Eliminó antes de tiempo (%)', i; end if;
  end loop;
  perform public.recurso_reportar(rid);
  if (select reportes from public.recursos_listar() where id = rid) <> 9 then raise exception 'Reporte duplicado'; end if;
  perform set_config('request.jwt.claim.sub', ids[12]::text, true);
  borrado := public.recurso_reportar(rid);
  if not borrado or exists (select 1 from public.recursos_listar() where id = rid) then raise exception 'No se eliminó con 10 reportes'; end if;

  -- el admin puede editar y borrar recursos ajenos
  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  rid := public.recurso_guardar(null, 'Club Barrial', cat, 'Calle 2', -34.8, -58.7, '', '', '');
  perform set_config('request.jwt.claim.sub', ids[12]::text, true);
  perform public.recurso_guardar(rid, 'Club Barrial 2', cat, 'Calle 2', -34.8, -58.7, '', '', '');
  perform public.recurso_eliminar(rid);
end $$;
select 'ok recursero';
