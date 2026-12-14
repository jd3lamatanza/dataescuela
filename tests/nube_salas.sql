-- Ejecutar después de 0137_nube_salas.sql dentro de una transacción revertida.
create temporary table nube_salas_ids as
select (select id from public.profiles order by id limit 1) as distrital,
       (select id from public.profiles order by id limit 1 offset 1) as areal,
       (select id from public.profiles order by id limit 1 offset 2) as escolar,
       null::uuid as acceso_a, null::uuid as acceso_b, gen_random_uuid() as participante;
grant select, update on nube_salas_ids to authenticated, anon;
do $$ begin
  if exists (select 1 from nube_salas_ids where distrital is null or areal is null or escolar is null) then raise exception 'Faltan perfiles de prueba'; end if;
  if has_function_privilege('anon', 'public.nube_expirar()', 'EXECUTE') or has_function_privilege('authenticated', 'public.nube_expirar()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.nube_sala_propia()', 'EXECUTE')
     or has_function_privilege('anon', 'public.nube_sala_latido()', 'EXECUTE') then raise exception 'Funciones internas expuestas'; end if;
  if not exists (select 1 from cron.job where jobname = 'dataescuela-nube-expirar' and active and command = 'select public.nube_expirar()') then raise exception 'Falta el trabajo automático'; end if;
end $$;
delete from public.simulaciones where actor_id in (select distrital from nube_salas_ids union select areal from nube_salas_ids union select escolar from nube_salas_ids);
update public.profiles set role = 'distrital', active = true where id = (select distrital from nube_salas_ids);
update public.profiles set role = 'areal', active = true where id = (select areal from nube_salas_ids);
update public.profiles set role = 'escolar', active = true where id = (select escolar from nube_salas_ids);

set local role authenticated;
do $$
declare b jsonb; rechazado boolean;
begin
  perform set_config('request.jwt.claim.sub', (select escolar::text from nube_salas_ids), true);
  begin perform public.nube_sala_latido(); rechazado := false; exception when others then rechazado := sqlerrm = 'Sin permiso'; end;
  if not rechazado then raise exception 'Un usuario escolar abrió una sala'; end if;

  perform set_config('request.jwt.claim.sub', (select distrital::text from nube_salas_ids), true);
  if public.nube_admin_estado() is not null then raise exception 'Hay estado sin sesión'; end if;
  begin perform public.nube_configurar('X', null, true, true); rechazado := false; exception when others then rechazado := sqlerrm like 'La sesión de la pizarra terminó%'; end;
  if not rechazado then raise exception 'Se configuró sin sesión activa'; end if;
  perform public.nube_sala_latido();
  b := public.nube_admin_estado();
  update nube_salas_ids set acceso_a = (b->>'acceso')::uuid where distrital is not null;
  perform public.nube_configurar_v2('Primera', null, false, true, true);
  perform public.nube_accion('iniciar');
  b := public.nube_admin_estado();
  if (b->>'finaliza')::timestamptz <> (b->>'vence_en')::timestamptz then raise exception 'Sin duración debe usar el vencimiento de la sala'; end if;
  if (b->>'vence_en')::timestamptz > clock_timestamp() + interval '24 hours' then raise exception 'La sala dura más de 24 horas'; end if;

  perform set_config('request.jwt.claim.sub', (select areal::text from nube_salas_ids), true);
  perform public.nube_sala_latido();
  b := public.nube_admin_estado();
  if (b->>'acceso')::uuid = (select acceso_a from nube_salas_ids) or b->>'consigna' <> '' then raise exception 'Las salas no son independientes'; end if;
  update nube_salas_ids set acceso_b = (b->>'acceso')::uuid where distrital is not null;
end $$;

set local role anon;
do $$
declare a uuid := (select acceso_a from nube_salas_ids); p uuid := (select participante from nube_salas_ids); rechazado boolean;
begin
  if not (public.nube_estado(a)->>'abierta')::boolean then raise exception 'La pizarra no es visible'; end if;
  if public.nube_estado((select acceso_b from nube_salas_ids))->>'consigna' <> '' then raise exception 'La otra sala no está vacía'; end if;
  perform public.nube_enviar(a, p, 'Escuela');
  begin perform public.nube_enviar(a, p, 'dos palabras'); rechazado := false; exception when others then rechazado := sqlerrm like 'Escribí una sola palabra%'; end;
  if not rechazado then raise exception 'Se aceptó una frase con espacios'; end if;
end $$;

set local role authenticated;
do $$
declare b jsonb; enlace uuid := (select acceso_a from nube_salas_ids);
begin
  perform set_config('request.jwt.claim.sub', (select distrital::text from nube_salas_ids), true);
  perform public.nube_accion('borrar');
  b := public.nube_admin_estado();
  if (b->>'acceso')::uuid <> enlace then raise exception 'Borrar cambió el enlace'; end if;
  if b->>'consigna' <> '' or b->>'duracion' is not null or b->>'finaliza' is not null or (b->>'abierta')::boolean
     or not (b->>'tiempo_real')::boolean or (b->>'multiples')::boolean or (b->>'bloquear_espacios')::boolean
     or jsonb_array_length(b->'palabras') <> 0 then raise exception 'Borrar no reinició la pizarra'; end if;
  perform public.nube_configurar('Segunda', 1, true, false);
  perform public.nube_accion('iniciar');
end $$;
set local role anon;
do $$
begin
  perform public.nube_enviar((select acceso_a from nube_salas_ids), gen_random_uuid(), 'Segunda');
  if public.nube_estado((select acceso_a from nube_salas_ids))->>'consigna' <> 'Segunda' then raise exception 'El enlace no sirve para la nueva pizarra'; end if;
end $$;

reset role;
update public.nube_salas set latido_en = clock_timestamp() - interval '91 seconds' where propietario = (select distrital from nube_salas_ids);
set local role anon;
do $$
declare rechazado boolean; a uuid := (select acceso_a from nube_salas_ids);
begin
  if public.nube_estado(a) is not null then raise exception 'El enlace sigue vigente sin sesión'; end if;
  begin perform public.nube_enviar(a, gen_random_uuid(), 'Tarde'); rechazado := false; exception when others then rechazado := sqlerrm = 'La pizarra no está recibiendo palabras.'; end;
  if not rechazado then raise exception 'Se aceptó una palabra sin sesión'; end if;
end $$;
reset role;
select public.nube_expirar();
do $$ begin
  if exists (select 1 from public.nube_salas where propietario = (select distrital from nube_salas_ids)) or exists (select 1 from public.nube_palabras where sala = (select distrital from nube_salas_ids)) then
    raise exception 'La limpieza no eliminó la sala vencida';
  end if;
  if not exists (select 1 from public.nube_salas where propietario = (select areal from nube_salas_ids)) then raise exception 'Se eliminó una sala activa'; end if;
end $$;

set local role authenticated;
do $$
declare b jsonb; anterior uuid := (select acceso_a from nube_salas_ids);
begin
  perform set_config('request.jwt.claim.sub', (select distrital::text from nube_salas_ids), true);
  perform public.nube_sala_latido();
  if (public.nube_admin_estado()->>'acceso')::uuid = anterior then raise exception 'Una sesión nueva reutilizó el enlace caducado'; end if;
  perform public.nube_sala_cerrar();
  if public.nube_admin_estado() is not null then raise exception 'Cerrar no eliminó la sala'; end if;
end $$;
reset role;
update public.nube_salas set vence_en = clock_timestamp() - interval '1 second' where propietario = (select areal from nube_salas_ids);
select public.nube_expirar();
do $$ begin
  if exists (select 1 from public.nube_salas where propietario = (select areal from nube_salas_ids)) then raise exception 'No caducó a las 24 horas'; end if;
end $$;
