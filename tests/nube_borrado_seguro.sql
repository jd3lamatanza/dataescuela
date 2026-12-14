-- Ejecutar dentro de una transacción revertida con la biblioteca safeupdate cargada.
create temporary table nube_borrado_guardia (id integer primary key);
insert into nube_borrado_guardia values (1);
do $$
declare rechazada boolean;
begin
  begin
    delete from nube_borrado_guardia;
    rechazada := false;
  exception when others then
    rechazada := sqlerrm like '%requires a WHERE clause%';
  end;
  if not rechazada then raise exception 'La protección safeupdate no está activa'; end if;
end $$;

create temporary table nube_borrado_perfiles as
select (select id from public.profiles order by id limit 1) as distrito,
       (select id from public.profiles order by id limit 1 offset 1) as escuela;
grant select on nube_borrado_perfiles to authenticated;
do $$ begin
  if exists (select 1 from nube_borrado_perfiles where distrito is null or escuela is null) then raise exception 'Faltan datos de prueba'; end if;
end $$;
delete from public.simulaciones where actor_id in (select distrito from nube_borrado_perfiles union select escuela from nube_borrado_perfiles);
update public.profiles set role = 'distrital', active = true where id = (select distrito from nube_borrado_perfiles);
update public.profiles set role = 'escolar', active = true where id = (select escuela from nube_borrado_perfiles);
delete from public.nube_palabras where id is not null;
insert into public.nube_palabras (participante, texto, clave) values
  ('00000000-0000-0000-0000-000000000001', 'UNO', 'uno'),
  ('00000000-0000-0000-0000-000000000002', 'DOS', 'dos');

set local role authenticated;
do $$
declare antes jsonb; despues jsonb; rechazado boolean;
begin
  perform set_config('request.jwt.claim.sub', (select escuela::text from nube_borrado_perfiles), true);
  begin
    perform public.nube_accion('borrar');
    rechazado := false;
  exception when others then
    rechazado := sqlerrm = 'Sin permiso';
  end;
  if not rechazado then raise exception 'Un usuario escolar pudo borrar'; end if;

  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_borrado_perfiles), true);
  antes := public.nube_admin_estado();
  if jsonb_array_length(antes->'palabras') <> 2 then raise exception 'Faltan participaciones de prueba'; end if;
  perform public.nube_accion('borrar');
  despues := public.nube_admin_estado();
  if jsonb_array_length(despues->'palabras') <> 0 then raise exception 'No se borraron todas las participaciones'; end if;
  if (antes - 'palabras') <> (despues - 'palabras') then raise exception 'Cambió la configuración de la pizarra'; end if;
  perform public.nube_accion('borrar');
end $$;
