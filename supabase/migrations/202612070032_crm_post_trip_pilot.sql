create table if not exists public.crm_post_trip_pilot (
 trip_id uuid primary key references public.crm_trips(id) on delete cascade,
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null,
 submitted_at timestamptz,
 service_score smallint check (service_score between 1 and 5),
 trip_score smallint check (trip_score between 1 and 5),
 liked text check (char_length(liked)<=1500),
 improvement text check (char_length(improvement)<=1500),
 contact_requested boolean not null default false
);
alter table public.crm_post_trip_pilot enable row level security;
revoke all on public.crm_post_trip_pilot from public,anon,authenticated;
grant select,insert,update on public.crm_post_trip_pilot to service_role;

create or replace function public.crm_post_trip_pilot_answer(p_hash text,p_service smallint,p_trip smallint,p_liked text,p_improvement text,p_contact boolean)
returns boolean language sql set search_path=public,pg_temp as $$
 with saved as (
  update public.crm_post_trip_pilot
  set submitted_at=now(),service_score=p_service,trip_score=p_trip,liked=nullif(p_liked,''),
  improvement=nullif(p_improvement,''),contact_requested=p_contact
  where token_hash=p_hash and expires_at>now() and submitted_at is null
  returning 1
 ) select exists(select 1 from saved)
$$;
revoke all on function public.crm_post_trip_pilot_answer(text,smallint,smallint,text,text,boolean) from public,anon,authenticated;
grant execute on function public.crm_post_trip_pilot_answer(text,smallint,smallint,text,text,boolean) to service_role;
