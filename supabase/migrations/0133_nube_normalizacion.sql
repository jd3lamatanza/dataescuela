create function public.nube_normalizar(p_texto text)
returns text language sql immutable set search_path = public as $$
  select btrim(regexp_replace(regexp_replace(
    regexp_replace(
      regexp_replace(
        replace(normalize(upper(coalesce(p_texto, '')), NFD), 'N' || U&'\0303', 'Ñ'),
        U&'[\0300-\036f]', '', 'g'),
      '\s+', ' ', 'g') collate "C",
    '[^A-ZÑ0-9 ]', '', 'g'), ' +', ' ', 'g'))
$$;

revoke all on function public.nube_normalizar(text) from public, anon, authenticated;

create or replace function public.nube_enviar(p_acceso uuid, p_participante uuid, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.nube_pizarra%rowtype; palabra text; clave_normalizada text;
begin
  select * into b from public.nube_pizarra where acceso = p_acceso for update;
  if not found or not b.abierta or (b.finaliza is not null and b.finaliza <= now()) then
    raise exception 'La pizarra no está recibiendo palabras.';
  end if;
  palabra := public.nube_normalizar(p_texto);
  if p_participante is null or char_length(palabra) not between 1 and 60 then
    raise exception 'Escribí un concepto con letras o números (hasta 60 caracteres).';
  end if;
  clave_normalizada := lower(palabra);
  if exists (select 1 from public.nube_palabras where participante = p_participante and public.nube_normalizar(texto) = palabra) then
    raise exception 'Ya enviaste ese concepto.';
  end if;
  if not b.multiples and exists (select 1 from public.nube_palabras where participante = p_participante) then
    raise exception 'Ya enviaste tu participación.';
  end if;
  insert into public.nube_palabras (participante, texto, clave) values (p_participante, palabra, clave_normalizada);
end $$;
