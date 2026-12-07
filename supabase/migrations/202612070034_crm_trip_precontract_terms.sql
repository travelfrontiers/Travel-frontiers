create table public.crm_trip_precontract (
  trip_id uuid primary key references public.crm_trips(id) on delete cascade,
  cancellation_terms text check (cancellation_terms is null or char_length(cancellation_terms) between 1 and 6000),
  updated_at timestamptz not null default now()
);
alter table public.crm_trip_precontract enable row level security;
revoke all on public.crm_trip_precontract from public, anon, authenticated;
grant select, insert, update on public.crm_trip_precontract to service_role;
