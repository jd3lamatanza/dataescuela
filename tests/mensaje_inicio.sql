-- Ejecutar dentro de una transacción revertida, después de aplicar 0131_mensaje_inicio.sql.
create temporary table mensaje_inicio_ids as
  select (select id from public.profiles p order by id limit 1) distrital,
         (select id from public.profiles p order by id limit 1 offset 1) escolar,
         (select id from public.profiles p order by id limit 1 offset 2) areal,
         (select id from public.profiles p order by id limit 1 offset 3) comun;
grant select on mensaje_inicio_ids to authenticated;
do $$ begin
  if exists (select 1 from mensaje_inicio_ids where distrital is null or escolar is null or areal is null or comun is null) then raise exception 'Faltan datos de prueba'; end if;
end $$;
delete from public.simulaciones where actor_id in (select unnest(array[distrital, escolar, areal, comun]) from mensaje_inicio_ids);
update public.profiles set role = 'distrital', active = true, permiso_avanzado = true where id = (select distrital from mensaje_inicio_ids);
update public.profiles set role = 'distrital', active = true, permiso_avanzado = false where id = (select comun from mensaje_inicio_ids);
update public.profiles set role = 'escolar', active = true where id = (select escolar from mensaje_inicio_ids);
update public.profiles set role = 'areal', active = true where id = (select areal from mensaje_inicio_ids);
delete from public.mensajes_inicio;
set local role authenticated;

do $$
declare rechazado boolean; v record; n integer;
begin
  perform set_config('request.jwt.claim.sub', (select distrital::text from mensaje_inicio_ids), true);
  perform public.mensaje_inicio_guardar('escolar', '  Hola escuelas ', '<p>Texto</p>', current_date - 1, current_date + 1);
  perform public.mensaje_inicio_guardar('areal', 'Vencido', '<p>Viejo</p>', current_date - 10, current_date - 5);
  perform public.mensaje_inicio_guardar('escolar', 'Hola escuelas', '<p>Actualizado</p>', current_date - 1, current_date + 1);
  select count(*) into n from public.mensajes_inicio_listar();
  if n <> 2 then raise exception 'Debe haber un mensaje por rol (hay %)', n; end if;
  begin perform public.mensaje_inicio_guardar('eoe', 'x', '<p>x</p>', current_date + 2, current_date); rechazado := false;
  exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Aceptó fechas invertidas'; end if;
  begin perform public.mensaje_inicio_guardar('distrital', 'x', '<p>x</p>', current_date, current_date); rechazado := false;
  exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Aceptó un rol inválido'; end if;
  begin perform public.mensaje_inicio_guardar('eoe', ' ', '<p>x</p>', current_date, current_date); rechazado := false;
  exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Aceptó título vacío'; end if;

  perform set_config('request.jwt.claim.sub', (select escolar::text from mensaje_inicio_ids), true);
  select * into v from public.mensaje_inicio_vigente();
  if v.titulo is distinct from 'Hola escuelas' or v.cuerpo <> '<p>Actualizado</p>' then raise exception 'Escolar no ve su mensaje vigente'; end if;
  begin perform public.mensaje_inicio_guardar('escolar', 'x', '<p>x</p>', current_date, current_date); rechazado := false;
  exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Un escolar pudo guardar'; end if;
  begin perform * from public.mensajes_inicio_listar(); rechazado := false;
  exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Un escolar pudo listar'; end if;

  perform set_config('request.jwt.claim.sub', (select areal::text from mensaje_inicio_ids), true);
  if exists (select 1 from public.mensaje_inicio_vigente()) then raise exception 'Se mostró un mensaje vencido o de otro rol'; end if;

  perform set_config('request.jwt.claim.sub', (select comun::text from mensaje_inicio_ids), true);
  begin perform public.mensaje_inicio_eliminar('escolar'); rechazado := false;
  exception when others then rechazado := true; end;
  if not rechazado then raise exception 'Distrital sin permiso avanzado pudo eliminar'; end if;

  perform set_config('request.jwt.claim.sub', (select distrital::text from mensaje_inicio_ids), true);
  perform public.mensaje_inicio_eliminar('escolar');
  select count(*) into n from public.mensajes_inicio_listar();
  if n <> 1 then raise exception 'No se eliminó el mensaje'; end if;
  begin perform * from public.mensajes_inicio; rechazado := false;
  exception when others then rechazado := true; end;
  if not rechazado then raise exception 'La tabla es legible directamente'; end if;
end $$;
select 'ok' as resultado;
