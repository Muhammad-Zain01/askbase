-- Run once as the project operator after reviewing schema ownership.
begin;
do $$
begin
  if to_regnamespace('askbase') is null then
    create schema askbase;
  elsif not exists (select from pg_namespace where nspname='askbase' and nspowner=current_user::regrole) then
    raise exception 'Review existing askbase ownership before installation';
  end if;
end $$;
create schema askbase_private;
revoke all on schema askbase_private from public;
create role askbase_gateway nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema askbase, askbase_private to askbase_gateway;
create table askbase_private.receipts (
  principal name not null default current_user,
  binding text not null,
  request_id text not null,
  outcome jsonb not null,
  recorded_at timestamptz not null default now(),
  primary key(principal,binding,request_id)
);
alter table askbase_private.receipts enable row level security;
create policy own_receipts on askbase_private.receipts using (principal=current_user) with check (principal=current_user);
grant select, insert(binding,request_id,outcome) on askbase_private.receipts to askbase_gateway;
commit;
