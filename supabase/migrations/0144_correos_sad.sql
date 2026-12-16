create table public.correos_sad (
  id uuid primary key default gen_random_uuid(),
  sad smallint not null check (sad in (1, 2)),
  nombre text not null check (nombre = trim(nombre) and length(nombre) between 1 and 120 and nombre !~ '[[:cntrl:]<>]'),
  email text not null check (email = trim(email) and length(email) <= 254 and email ~ '^[^[:space:][:cntrl:]@<>]+@[^[:space:][:cntrl:]@<>]+\.[^[:space:][:cntrl:]@<>]+$')
);

alter table public.correos_sad enable row level security;
revoke all on public.correos_sad from public, anon, authenticated;
grant select, insert, update, delete on public.correos_sad to authenticated;
grant all on public.correos_sad to service_role;
create policy correos_sad_select on public.correos_sad for select to authenticated using (public.tiene_permiso_avanzado());
create policy correos_sad_insert on public.correos_sad for insert to authenticated with check (public.tiene_permiso_avanzado());
create policy correos_sad_update on public.correos_sad for update to authenticated using (public.tiene_permiso_avanzado()) with check (public.tiene_permiso_avanzado());
create policy correos_sad_delete on public.correos_sad for delete to authenticated using (public.tiene_permiso_avanzado());
