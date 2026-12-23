-- Private temporary copies of explicitly reviewed travel documents.
-- The NAS original is not changed. Only the server service role can access the registry.
create table public.crm_travel_document_shares (
  id uuid primary key,
  trip_id uuid not null,
  document_id uuid not null,
  operation_id uuid not null,
  storage_id text not null check (storage_id ~ '^nas_[0-9a-f-]{36}$'),
  role text not null check (role in ('voucher','itinerary','insurance','other')),
  file_name text not null check (length(file_name) between 1 and 240),
  byte_size integer not null check (byte_size between 6 and 20971520),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_on date not null,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  revoked_at timestamptz,
  purged_at timestamptz
);
alter table public.crm_travel_document_shares enable row level security;
revoke all on table public.crm_travel_document_shares from public, anon, authenticated;
grant select,insert,update,delete on table public.crm_travel_document_shares to service_role;
create index crm_travel_document_shares_trip_idx on public.crm_travel_document_shares(trip_id, created_at desc);
create index crm_travel_document_shares_cleanup_idx on public.crm_travel_document_shares(expires_on,created_at) where purged_at is null;
-- No storage policy grants anonymous or authenticated access; only scoped signed URLs.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('crm-travel-document-shares','crm-travel-document-shares',false,20971520,array['application/pdf']);
