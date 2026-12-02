-- Ejecutar después de 0121 dentro de una transacción que se revierte al finalizar.
create temporary table aa_test (dis uuid, esc uuid);
grant select on aa_test to authenticated;
do $$
declare dis uuid := gen_random_uuid(); esc uuid := gen_random_uuid();
begin
  perform public._crear_auth(dis, dis::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role) values (dis, 'aa-' || dis::text, 'Autora AA', 'distrital');
  perform public._crear_auth(esc, esc::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, cue) values (esc, 'ae-' || esc::text, 'Escolar AA', 'escolar', 'aa' || substr(esc::text, 1, 6));
  insert into public.acreditacion_eventos(nombre, lugar, fecha, hora_inicio, hora_fin, descripcion, autor_id)
    values ('Evento AA', 'Sala', current_date, '09:00', '10:00', 'x', dis);
  insert into aa_test values (dis, esc);
end $$;
set local role authenticated;
do $$
declare t record; n integer;
begin
  select * into t from aa_test;
  perform set_config('request.jwt.claim.sub', t.dis::text, true);
  select count(*) into n from public.acreditacion_autores() where id = t.dis and nombre = 'Autora AA';
  if n <> 1 then raise exception 'distrital debe ver el autor'; end if;
  perform set_config('request.jwt.claim.sub', t.esc::text, true);
  select count(*) into n from public.acreditacion_autores();
  if n <> 0 then raise exception 'escolar no ve autores'; end if;
end $$;
select 'ok acreditacion_autores';
