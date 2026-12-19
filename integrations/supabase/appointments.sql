begin;
create role askbase_booking_owner nologin noinherit nobypassrls;
create table askbase.slots (code text primary key, starts_at timestamptz not null,
  contact text, confirmation uuid unique);
alter table askbase.slots enable row level security;
create policy booking on askbase.slots to askbase_booking_owner using (true) with check (true);
grant usage,create on schema askbase to askbase_booking_owner;
grant select(code,starts_at,confirmation), update(contact,confirmation) on askbase.slots to askbase_booking_owner;
create view askbase.available_slots with (security_barrier=true) as
  select code, starts_at from askbase.slots where confirmation is null and starts_at>now();
alter view askbase.available_slots owner to askbase_booking_owner;
grant select on askbase.available_slots to askbase_gateway;
create function askbase.reserve_slot(slot_code text, email text)
returns table(reference uuid) language sql security definer set search_path=pg_catalog as $$
  update askbase.slots set contact=email,confirmation=gen_random_uuid()
  where code=slot_code and confirmation is null and starts_at>now() and length(email)>0
  returning confirmation
$$;
alter function askbase.reserve_slot(text,text) owner to askbase_booking_owner;
revoke all on function askbase.reserve_slot(text,text) from public;
grant execute on function askbase.reserve_slot(text,text) to askbase_gateway;
revoke create on schema askbase from askbase_booking_owner;
commit;
