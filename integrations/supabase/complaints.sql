begin;
create table askbase.complaints (
  reference uuid primary key default gen_random_uuid(),
  category text not null,
  description text not null,
  status text not null default 'open' check(status in ('open','closed')),
  received timestamptz not null default now()
);
alter table askbase.complaints enable row level security;
create policy intake on askbase.complaints for insert to askbase_gateway with check (status='open');
create policy staff_read on askbase.complaints for select to askbase_gateway using (true);
create policy staff_edit on askbase.complaints for update to askbase_gateway using (true);
grant select(reference,status),insert(category,description),update(status) on askbase.complaints to askbase_gateway;
commit;
