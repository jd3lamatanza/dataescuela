-- Ejecutar dentro de una transacción revertida después de 0133_nube_normalizacion.sql.
do $$
begin
  if public.nube_normalizar('  Niño  áéíóú ü N' || U&'\0303' || '! 2026 😊  ') <> 'NIÑO AEIOU U Ñ 2026' then
    raise exception 'Normalización incorrecta';
  end if;
  if public.nube_normalizar('¿¡🌟?!') <> '' then raise exception 'No eliminó símbolos'; end if;
  if public.nube_normalizar('hola ! mundo') <> 'HOLA MUNDO' then raise exception 'No normalizó espacios después de quitar símbolos'; end if;
end $$;

update public.nube_pizarra set consigna = 'Prueba', abierta = true, finaliza = null, multiples = true where unica;
delete from public.nube_palabras;
insert into public.nube_palabras (participante, texto, clave)
values ('00000000-0000-0000-0000-000000000001', 'Niñez!', 'niñez!');
create temporary table nube_normalizacion_acceso as select acceso from public.nube_pizarra where unica;
grant select on nube_normalizacion_acceso to anon;
set local role anon;
do $$
declare a uuid := (select acceso from nube_normalizacion_acceso); rechazado boolean;
begin
  begin
    perform public.nube_enviar(a, '00000000-0000-0000-0000-000000000001', 'NIÑEZ');
    rechazado := false;
  exception when others then rechazado := sqlerrm = 'Ya enviaste ese concepto.'; end;
  if not rechazado then raise exception 'Aceptó un duplicado de una participación anterior'; end if;
  begin
    perform public.nube_enviar(a, gen_random_uuid(), '🌟!!!');
    rechazado := false;
  exception when others then rechazado := sqlerrm like 'Escribí un concepto%'; end;
  if not rechazado then raise exception 'Aceptó un concepto vacío después de normalizar'; end if;
  perform public.nube_enviar(a, '00000000-0000-0000-0000-000000000002', 'Niño ágil! 2026');
end $$;
reset role;
do $$
begin
  if not exists (select 1 from public.nube_palabras where participante = '00000000-0000-0000-0000-000000000002' and texto = 'NIÑO AGIL 2026') then
    raise exception 'No guardó el concepto normalizado';
  end if;
end $$;
