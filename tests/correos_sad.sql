-- Ejecutar dentro de una transacción revertida.
create temporary table correos_sad_test (avanzado uuid, distrital uuid, areal uuid, contacto uuid);
grant select on correos_sad_test to authenticated;

do $$
declare a uuid := gen_random_uuid(); d uuid := gen_random_uuid(); i uuid := gen_random_uuid(); c uuid := gen_random_uuid();
begin
  if has_table_privilege('anon', 'public.correos_sad', 'select') then raise exception 'Contactos accesibles a anónimos'; end if;
  perform public._crear_auth(a, a::text || '@example.invalid', 'clave-prueba-1234');
  perform public._crear_auth(d, d::text || '@example.invalid', 'clave-prueba-1234');
  perform public._crear_auth(i, i::text || '@example.invalid', 'clave-prueba-1234');
  insert into public.profiles(id, login, name, role, active, permiso_avanzado) values
    (a, 'sad-' || a::text, 'Avanzado', 'distrital', true, true),
    (d, 'sad-' || d::text, 'Distrital', 'distrital', true, false),
    (i, 'sad-' || i::text, 'Areal', 'areal', true, false);
  insert into public.correos_sad(id, sad, nombre, email) values (c, 1, 'Contacto', 'contacto@example.invalid');
  insert into correos_sad_test values (a, d, i, c);
end $$;

set local role authenticated;
do $$
declare t correos_sad_test%rowtype; actor uuid; cantidad integer; rechazado boolean;
begin
  select * into t from correos_sad_test;
  foreach actor in array array[t.distrital, t.areal] loop
    perform set_config('request.jwt.claim.sub', actor::text, true);
    if exists (select 1 from public.correos_sad where id = t.contacto) then raise exception 'Usuario sin permiso puede leer'; end if;
    rechazado := false;
    begin insert into public.correos_sad(sad, nombre, email) values (1, 'Sin permiso', 'x@example.invalid');
    exception when insufficient_privilege then rechazado := true; end;
    if not rechazado then raise exception 'Usuario sin permiso puede agregar'; end if;
    update public.correos_sad set nombre = 'Alterado' where id = t.contacto;
    get diagnostics cantidad = row_count;
    if cantidad <> 0 then raise exception 'Usuario sin permiso puede editar'; end if;
    delete from public.correos_sad where id = t.contacto;
    get diagnostics cantidad = row_count;
    if cantidad <> 0 then raise exception 'Usuario sin permiso puede eliminar'; end if;
  end loop;
  perform set_config('request.jwt.claim.sub', t.avanzado::text, true);
  insert into public.correos_sad(sad, nombre, email) values (2, 'SAD dos', 'sad2@example.invalid');
  update public.correos_sad set sad = 2, nombre = 'Actualizado', email = 'nuevo@example.invalid' where id = t.contacto;
  if not exists (select 1 from public.correos_sad where id = t.contacto and sad = 2 and nombre = 'Actualizado' and email = 'nuevo@example.invalid') then
    raise exception 'Edición no guardada';
  end if;
  rechazado := false;
  begin insert into public.correos_sad(sad, nombre, email) values (3, 'Inválido', 'x@example.invalid');
  exception when check_violation then rechazado := true; end;
  if not rechazado then raise exception 'Se aceptó SAD inválida'; end if;
  rechazado := false;
  begin insert into public.correos_sad(sad, nombre, email) values (1, 'Inválido', 'no-es-correo');
  exception when check_violation then rechazado := true; end;
  if not rechazado then raise exception 'Se aceptó correo inválido'; end if;
  delete from public.correos_sad where id = t.contacto;
  if exists (select 1 from public.correos_sad where id = t.contacto) then raise exception 'Contacto no eliminado'; end if;
end $$;
reset role;
select 'ok correos_sad';
