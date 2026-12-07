create table if not exists public.crm_post_trip (
 trip_id uuid primary key references public.crm_trips(id) on delete cascade,
 paused boolean not null default false,
 pause_reason text check (char_length(pause_reason)<=500),
 resumed_on date,
 invited_at timestamptz,
 reminded_at timestamptz,
 dispatch text check (dispatch in ('invite','reminder')),
 claimed_at timestamptz,
 contact_id uuid references public.crm_clients(id) on delete set null,
 recipient text,
 token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz,
 submitted_at timestamptz,
 service_score smallint check (service_score between 1 and 5),
 trip_score smallint check (trip_score between 1 and 5),
 liked text check (char_length(liked)<=1500),
 improvement text check (char_length(improvement)<=1500),
 contact_requested boolean not null default false
);
alter table public.crm_post_trip enable row level security;
revoke all on public.crm_post_trip from public, anon, authenticated;
grant select,insert,update on public.crm_post_trip to service_role;

create or replace function public.crm_post_trip_pause(p_trip uuid,p_paused boolean,p_reason text)
returns void language sql set search_path=public,pg_temp as $$
 insert into public.crm_post_trip(trip_id,paused,pause_reason,resumed_on)
 select id,p_paused,case when p_paused then nullif(p_reason,'') end,
 case when not p_paused then (now() at time zone 'Europe/Lisbon')::date end
 from public.crm_trips where id=p_trip and archived_at is null and status<>'cancelled'
 on conflict (trip_id) do update set paused=excluded.paused,pause_reason=excluded.pause_reason,
 resumed_on=case when crm_post_trip.paused and not excluded.paused then excluded.resumed_on else crm_post_trip.resumed_on end;
$$;

create or replace function public.crm_post_trip_claim(p_start date)
returns table(trip_id uuid,destination text,full_name text,email text,kind text,expiry timestamptz)
language plpgsql set search_path=public,pg_temp as $$
declare today date := (now() at time zone 'Europe/Lisbon')::date; candidate record; s public.crm_post_trip; action text;
begin
 for candidate in
  select t.id,t.destination,c.id as client_id,c.email,c.full_name
  from public.crm_trips t join public.crm_clients c on c.id=t.client_id
  left join public.crm_post_trip p on p.trip_id=t.id
  where t.status in ('confirmed','completed','travelling') and t.archived_at is null
   and t.return_date>=p_start and t.return_date<=today-2
   and greatest(t.return_date+2,coalesce(p.resumed_on,t.return_date+2))>=today-14
   and (p.trip_id is null or (not p.paused and p.dispatch is null and p.submitted_at is null))
   and (p.invited_at is null or (p.reminded_at is null and p.invited_at<=now()-interval '5 days'
     and p.expires_at>now() and p.contact_id=c.id and p.recipient=c.email))
   and c.email is not null and length(c.email)<=254 and c.email ~ '^[^[:space:]@<>;,]+@[^[:space:]@<>;,]+\.[^[:space:]@<>;,]+$'
  order by t.return_date,t.id for update of t skip locked limit 4
 loop
  insert into public.crm_post_trip as p(trip_id) values(candidate.id) on conflict on constraint crm_post_trip_pkey do nothing;
  select p.* into s from public.crm_post_trip p where p.trip_id=candidate.id for update;
  if s.paused or s.dispatch is not null or s.submitted_at is not null then continue; end if;
  if s.invited_at is null then action:='invite';
  elsif s.reminded_at is null and s.invited_at<=now()-interval '5 days' and s.expires_at>now()
    and s.contact_id=candidate.client_id and s.recipient=candidate.email then action:='reminder';
  else continue; end if;
  update public.crm_post_trip p set dispatch=action,claimed_at=now(),
    contact_id=candidate.client_id,recipient=candidate.email,
    expires_at=coalesce(p.expires_at,now()+interval '60 days') where p.trip_id=candidate.id returning p.* into s;
  return query select candidate.id,candidate.destination,candidate.full_name,candidate.email,action,s.expires_at;
 end loop;
end
$$;

create or replace function public.crm_post_trip_ready(p_trip uuid,p_hash text,p_kind text,p_start date)
returns boolean language sql set search_path=public,pg_temp as $$
 with ready as (
  update public.crm_post_trip as p set token_hash=p_hash
  from public.crm_trips t,public.crm_clients c
  where p.trip_id=p_trip and p.dispatch=p_kind and not p.paused and p.submitted_at is null
   and p.expires_at>now() and t.id=p.trip_id and t.archived_at is null
   and t.status in ('confirmed','completed','travelling') and t.return_date>=p_start
   and t.return_date<=(now() at time zone 'Europe/Lisbon')::date-2
   and c.id=t.client_id and p.contact_id=c.id and p.recipient=c.email
  returning 1
 ) select exists(select 1 from ready)
$$;

create or replace function public.crm_post_trip_finish(p_trip uuid,p_kind text,p_result text)
returns void language sql set search_path=public,pg_temp as $$
 update public.crm_post_trip
 set dispatch=null,claimed_at=null,
 invited_at=case when p_result='sent' and p_kind='invite' then now() else invited_at end,
 reminded_at=case when p_result='sent' and p_kind='reminder' then now() else reminded_at end,
 token_hash=case when p_result='skipped' and p_kind='invite' then null else token_hash end,
 expires_at=case when p_result='skipped' and p_kind='invite' then null else expires_at end
 where trip_id=p_trip and dispatch=p_kind and p_result in ('sent','skipped')
$$;

create or replace function public.crm_post_trip_answer(p_hash text,p_service smallint,p_trip smallint,p_liked text,p_improvement text,p_contact boolean)
returns boolean language plpgsql set search_path=public,pg_temp as $$
declare tid uuid;
begin
 update public.crm_post_trip p set submitted_at=now(),service_score=p_service,trip_score=p_trip,
  liked=nullif(p_liked,''),improvement=nullif(p_improvement,''),contact_requested=p_contact
 where p.token_hash=p_hash and p.expires_at>now() and p.submitted_at is null
   and (p.invited_at is not null or p.dispatch='invite')
 returning p.trip_id into tid;
 if tid is null then return false; end if;
 if least(p_service,p_trip)<=2 or p_contact then
  insert into public.crm_trip_tasks(trip_id,title,due_at,sort_order)
  values(tid,'Dar seguimento ao feedback pós-viagem',now(),0);
 end if;
 return true;
end
$$;

revoke all on function public.crm_post_trip_pause(uuid,boolean,text),public.crm_post_trip_claim(date),
 public.crm_post_trip_ready(uuid,text,text,date),public.crm_post_trip_finish(uuid,text,text),
 public.crm_post_trip_answer(text,smallint,smallint,text,text,boolean) from public,anon,authenticated;
grant execute on function public.crm_post_trip_pause(uuid,boolean,text),public.crm_post_trip_claim(date),
 public.crm_post_trip_ready(uuid,text,text,date),public.crm_post_trip_finish(uuid,text,text),
 public.crm_post_trip_answer(text,smallint,smallint,text,text,boolean) to service_role;
