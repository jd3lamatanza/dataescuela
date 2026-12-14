-- Ejecutar después de 0136_nube_caducidad.sql dentro de una transacción revertida.
create temporary table nube_caducidad_ids as
select (select id from public.profiles order by id limit 1) as distrito,
       (select id from public.profiles order by id limit 1 offset 1) as escuela,
       null::uuid as acceso, null::timestamptz as vence;
grant select, update on nube_caducidad_ids to authenticated, anon;
do $$
begin
  if exists (select 1 from nube_caducidad_ids where distrito is null or escuela is null) then raise exception 'Faltan perfiles de prueba'; end if;
  if has_function_privilege('anon', 'public.nube_expirar()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.nube_expirar()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.nube_reiniciar_datos()', 'EXECUTE') then
    raise exception 'Un cliente puede ejecutar la limpieza interna';
  end if;
  if not exists (select 1 from cron.job where jobname = 'dataescuela-nube-expirar'
    and schedule = '* * * * *' and active and command = 'select public.nube_expirar()') then
    raise exception 'Falta el trabajo automático';
  end if;
end $$;
delete from public.simulaciones where actor_id in (select distrito from nube_caducidad_ids union select escuela from nube_caducidad_ids);
update public.profiles set role = 'distrital', active = true where id = (select distrito from nube_caducidad_ids);
update public.profiles set role = 'escolar', active = true where id = (select escuela from nube_caducidad_ids);
select public.nube_reiniciar_datos();
select public.nube_expirar();
do $$ begin
  if exists (select 1 from public.nube_pizarra where unica and (consigna <> '' or vence_en is not null)) then raise exception 'La pizarra limpia cambió sin estar vencida'; end if;
end $$;

set local role authenticated;
do $$
declare b jsonb; comienzo timestamptz; fin timestamptz; rechazado boolean;
begin
  perform set_config('request.jwt.claim.sub', (select escuela::text from nube_caducidad_ids), true);
  begin
    perform public.nube_accion('borrar');
    rechazado := false;
  exception when others then rechazado := sqlerrm = 'Sin permiso'; end;
  if not rechazado then raise exception 'Un usuario escolar pudo borrar'; end if;

  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_caducidad_ids), true);
  perform public.nube_configurar_v2('Consigna de prueba', null, false, true, true);
  comienzo := clock_timestamp();
  perform public.nube_accion('iniciar');
  fin := clock_timestamp();
  b := public.nube_admin_estado();
  if (b->>'vence_en')::timestamptz < comienzo + interval '24 hours'
     or (b->>'vence_en')::timestamptz > fin + interval '24 hours'
     or (b->>'finaliza')::timestamptz <> (b->>'vence_en')::timestamptz then
    raise exception 'El inicio sin duración no fijó el plazo de 24 horas';
  end if;
  update nube_caducidad_ids set acceso = (b->>'acceso')::uuid, vence = (b->>'vence_en')::timestamptz where distrito is not null;
  perform public.nube_enviar((b->>'acceso')::uuid, gen_random_uuid(), 'Escuela');
  perform public.nube_accion('finalizar');
  perform public.nube_configurar('Consigna de prueba', 1, true, true);
  if not (public.nube_admin_estado()->>'bloquear_espacios')::boolean then raise exception 'El RPC anterior perdió la opción de espacios'; end if;
  perform public.nube_accion('iniciar');
  b := public.nube_admin_estado();
  if (b->>'vence_en')::timestamptz <> (select vence from nube_caducidad_ids)
     or (b->>'finaliza')::timestamptz >= (b->>'vence_en')::timestamptz
     or jsonb_array_length(b->'palabras') <> 1 then
    raise exception 'Reiniciar modificó el vencimiento o perdió participaciones';
  end if;
  perform public.nube_accion('borrar');
  b := public.nube_admin_estado();
  if (b->>'acceso')::uuid = (select acceso from nube_caducidad_ids)
     or b->>'consigna' <> '' or b->>'duracion' is not null or b->>'finaliza' is not null
     or b->>'vence_en' is not null or (b->>'abierta')::boolean
     or not (b->>'tiempo_real')::boolean or (b->>'multiples')::boolean
     or (b->>'bloquear_espacios')::boolean or jsonb_array_length(b->'palabras') <> 0 then
    raise exception 'El borrado manual no restauró todos los datos';
  end if;
end $$;

set local role anon;
do $$
declare rechazado boolean; a uuid := (select acceso from nube_caducidad_ids);
begin
  if public.nube_estado(a) is not null then raise exception 'El enlace borrado sigue activo'; end if;
  begin
    perform public.nube_enviar(a, gen_random_uuid(), 'Después del borrado');
    rechazado := false;
  exception when others then rechazado := sqlerrm = 'La pizarra no está recibiendo palabras.'; end;
  if not rechazado then raise exception 'Se aceptó una participación con el enlace borrado'; end if;
end $$;

set local role authenticated;
do $$
declare b jsonb;
begin
  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_caducidad_ids), true);
  perform public.nube_configurar_v2('Otra consigna', null, false, true, true);
  perform public.nube_accion('iniciar');
  b := public.nube_admin_estado();
  update nube_caducidad_ids set acceso = (b->>'acceso')::uuid where distrito is not null;
  perform public.nube_enviar((b->>'acceso')::uuid, gen_random_uuid(), 'Escuela');
end $$;
reset role;
select public.nube_expirar();
do $$ begin
  if not exists (select 1 from public.nube_pizarra where unica and acceso = (select acceso from nube_caducidad_ids)
    and consigna = 'Otra consigna' and vence_en > clock_timestamp())
    or (select count(*) from public.nube_palabras) <> 1 then
    raise exception 'Se eliminaron datos antes del vencimiento';
  end if;
end $$;
update public.nube_pizarra set vence_en = clock_timestamp() - interval '1 second',
  finaliza = clock_timestamp() + interval '10 minutes' where unica;
set local role anon;
do $$
declare rechazado boolean; a uuid := (select acceso from nube_caducidad_ids);
begin
  if public.nube_estado(a) is not null then raise exception 'El enlace vencido sigue visible antes del trabajo'; end if;
  begin
    perform public.nube_enviar(a, gen_random_uuid(), 'Fuera de plazo');
    rechazado := false;
  exception when others then rechazado := sqlerrm = 'La pizarra no está recibiendo palabras.'; end;
  if not rechazado then raise exception 'Se aceptó una participación después de las 24 horas'; end if;
end $$;
reset role;
select public.nube_expirar();
do $$
declare b public.nube_pizarra%rowtype;
begin
  select * into b from public.nube_pizarra where unica;
  if b.acceso = (select acceso from nube_caducidad_ids) or b.consigna <> '' or b.duracion is not null
     or b.finaliza is not null or b.vence_en is not null or b.abierta or not b.tiempo_real
     or b.multiples or b.bloquear_espacios or exists (select 1 from public.nube_palabras) then
    raise exception 'El trabajo automático no eliminó todos los datos';
  end if;
end $$;

set local role authenticated;
do $$
declare b jsonb;
begin
  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_caducidad_ids), true);
  perform public.nube_configurar('Vence en consulta', null, true, false);
  perform public.nube_accion('iniciar');
  b := public.nube_admin_estado();
  update nube_caducidad_ids set acceso = (b->>'acceso')::uuid where distrito is not null;
  perform public.nube_accion('finalizar');
end $$;
reset role;
update public.nube_pizarra set vence_en = clock_timestamp() - interval '1 second' where unica;
set local role authenticated;
do $$
declare b jsonb;
begin
  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_caducidad_ids), true);
  b := public.nube_admin_estado();
  if b->>'consigna' <> '' or b->>'vence_en' is not null or (b->>'acceso')::uuid = (select acceso from nube_caducidad_ids) then
    raise exception 'La consulta administrativa no limpió la pizarra vencida';
  end if;
end $$;

set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_caducidad_ids), true);
  perform public.nube_configurar('Plazo corto', 1440, true, false);
  perform public.nube_accion('iniciar');
  perform public.nube_accion('finalizar');
end $$;
reset role;
update public.nube_pizarra set vence_en = clock_timestamp() + interval '30 seconds' where unica;
set local role authenticated;
do $$
declare b jsonb;
begin
  perform set_config('request.jwt.claim.sub', (select distrito::text from nube_caducidad_ids), true);
  perform public.nube_accion('iniciar');
  b := public.nube_admin_estado();
  if (b->>'finaliza')::timestamptz <> (b->>'vence_en')::timestamptz then
    raise exception 'La duración configurada supera el plazo máximo de la encuesta';
  end if;
end $$;
