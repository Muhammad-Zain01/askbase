begin;
create table askbase.leads (
  reference uuid primary key default gen_random_uuid(),
  contact text not null check (length(contact) between 1 and 320),
  topic text not null check (length(topic) between 1 and 500),
  created_at timestamptz not null default now()
);
alter table askbase.leads enable row level security;
create policy submit_lead on askbase.leads for insert to askbase_gateway with check (true);
create policy lead_reference on askbase.leads for select to askbase_gateway using (true);
grant insert(contact, topic), select(reference) on askbase.leads to askbase_gateway;
commit;
