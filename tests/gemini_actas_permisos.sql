-- Ejecutar después de 0130 dentro de una transacción que se revierte.
create temporary table gemini_actas_test (areal uuid, escolar uuid, distrital uuid, limitado uuid);
grant select on gemini_actas_test to authenticated;
do $$
declare a uuid := gen_random_uuid(); e uuid := gen_random_uuid(); d uuid := gen_random_uuid(); l uuid := gen_random_uuid();
begin
  perform public._crear_auth(a, a::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(e, e::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(d, d::text || '@example.invalid', 'clave-uno-1234');
  perform public._crear_auth(l, l::text || '@example.invalid', 'clave-uno-1234');
  insert into public.profiles(id, login, name, role, permiso_avanzado, active) values
    (a, a::text, 'Inspector prueba', 'areal', false, true),
    (e, e::text, 'Escuela prueba', 'escolar', false, true),
    (d, d::text, 'Distrito avanzado', 'distrital', true, true),
    (l, l::text, 'Distrito limitado', 'distrital', false, true);
  insert into public.actas_configuracion(id, membrete, gemini_prompt, gemini_modelo) values (true, 'Membrete previo', 'Pautas previas', 'gemini-flash-latest')
    on conflict (id) do update set membrete = excluded.membrete, gemini_prompt = excluded.gemini_prompt, gemini_modelo = excluded.gemini_modelo;
  insert into gemini_actas_test values (a, e, d, l);
end $$;
set local role authenticated;
do $$
declare t record; bloqueado boolean := false;
begin
  select * into t from gemini_actas_test;
  perform set_config('request.jwt.claim.sub', t.distrital::text, true);
  if public.gemini_config_obtener()->>'modelo' <> 'gemini-flash-latest' then raise exception 'Modelo inicial incorrecto'; end if;
  perform public.gemini_config_guardar('Pautas nuevas', 'clave.ficticia_primera');
  if public.gemini_config_obtener()->>'clave_configurada' <> 'true'
    or public.gemini_config_obtener()->>'prompt' <> 'Pautas nuevas'
    or public.gemini_config_obtener()::text like '%clave.ficticia_primera%' then raise exception 'Estado de clave incorrecto'; end if;
  perform public.gemini_config_guardar('Pautas finales', null);
  if public.gemini_config_obtener()->>'clave_configurada' <> 'true' then raise exception 'No se conservó la clave'; end if;
  perform public.gemini_config_guardar('Pautas finales', null, 'gemini-3.5-flash-lite');
  if public.gemini_config_obtener()->>'modelo' <> 'gemini-3.5-flash-lite' then raise exception 'No se guardó el modelo'; end if;
  perform public.gemini_config_guardar('Pautas nuevas', 'clave_ficticia_segunda');
  if public.gemini_config_obtener()->>'modelo' <> 'gemini-3.5-flash-lite' then raise exception 'El formulario anterior cambió el modelo'; end if;
  bloqueado := false;
  begin perform public.gemini_config_guardar('Pautas nuevas', null, '../otro'); exception when raise_exception then bloqueado := true; end;
  if not bloqueado then raise exception 'Se aceptó un modelo inválido'; end if;
  bloqueado := false;
  begin perform public.gemini_config_guardar('Pautas nuevas', 'clave ficticia inválida'); exception when raise_exception then bloqueado := true; end;
  if not bloqueado then raise exception 'Se aceptó una clave con caracteres inválidos'; end if;
  if (select membrete from public.actas_configuracion where id) <> 'Membrete previo' then raise exception 'Se modificó el membrete'; end if;
  perform public.simular_iniciar(t.areal);
  bloqueado := false;
  begin perform public.gemini_config_guardar('Ajeno', 'clave_ficticia_tercera'); exception when raise_exception then bloqueado := true; end;
  if not bloqueado then raise exception 'Distrital simulado puede modificar la clave'; end if;
  perform public.simular_salir();
  perform set_config('request.jwt.claim.sub', t.areal::text, true);
  if (select gemini_prompt from public.actas_configuracion where id) <> 'Pautas nuevas' then raise exception 'El inspector no lee las pautas'; end if;
  bloqueado := false;
  begin perform public.gemini_config_guardar('Ajeno', null, 'gemini-4-hydrogen'); exception when raise_exception then bloqueado := true; end;
  if not bloqueado then raise exception 'Areal puede modificar el modelo'; end if;
  bloqueado := false;
  begin perform public.gemini_config_guardar('Ajeno', 'clave_ficticia_tercera'); exception when raise_exception then bloqueado := true; end;
  if not bloqueado then raise exception 'Areal puede modificar la clave'; end if;
  bloqueado := false;
  begin perform public.gemini_config_obtener(); exception when raise_exception then bloqueado := true; end;
  if not bloqueado then raise exception 'Areal accede al estado de la clave'; end if;
  bloqueado := false;
  begin perform public.gemini_clave_lectura(); exception when insufficient_privilege then bloqueado := true; end;
  if not bloqueado then raise exception 'Areal puede leer la clave'; end if;
  update public.actas_configuracion set gemini_prompt = 'No permitido' where id;
  if found then raise exception 'El inspector puede modificar las pautas'; end if;
  perform set_config('request.jwt.claim.sub', t.escolar::text, true);
  if exists (select 1 from public.actas_configuracion) then raise exception 'Escolar puede leer las pautas'; end if;
  perform set_config('request.jwt.claim.sub', t.limitado::text, true);
  bloqueado := false;
  begin perform public.gemini_config_guardar('Ajeno', 'clave_ficticia_tercera'); exception when raise_exception then bloqueado := true; end;
  if not bloqueado then raise exception 'Distrital limitado puede modificar la clave'; end if;
  update public.actas_configuracion set gemini_prompt = 'No permitido' where id;
  if found then raise exception 'El distrital sin permiso avanzado puede modificar las pautas'; end if;
  perform set_config('request.jwt.claim.sub', t.distrital::text, true);
  perform public.gemini_config_guardar(repeat('x', 4001), null);
  if length(public.gemini_config_obtener()->>'prompt') <> 4001 then raise exception 'No se guardó la personalización extensa'; end if;
end $$;
reset role;
set local role service_role;
do $$ begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  if public.gemini_clave_lectura() <> 'clave_ficticia_segunda' then raise exception 'El servicio no recibió la clave actual'; end if;
end $$;
reset role;
select 'ok gemini_actas_permisos';
