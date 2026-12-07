-- Anonymous likes and short-lived throttling. No public/direct access.
create table if not exists public.tf_forum_like (
  post_id text not null check (post_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(post_id)<=120),
  voter_hash text not null check (voter_hash ~ '^[0-9a-f]{64}$'),
  primary key (post_id, voter_hash)
);
alter table public.tf_forum_like enable row level security;
revoke all on public.tf_forum_like from public, anon, authenticated;

create table if not exists public.tf_forum_event_guard (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('comment','like')),
  peer_hash text not null,
  key_hash text not null,
  happened_at timestamptz not null default now()
);
create index if not exists tf_forum_event_guard_date on public.tf_forum_event_guard(kind,happened_at);
alter table public.tf_forum_event_guard enable row level security;
revoke all on public.tf_forum_event_guard from public, anon, authenticated;

create or replace function public.tf_forum_try_event(p_kind text, p_peer text,p_key text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  n timestamptz := now();
begin
  if p_kind not in ('comment','like') or p_peer !~ '^[0-9a-f]{64}$' or p_key !~ '^[0-9a-f]{64}$'
     or p_kind is null or p_peer is null or p_key is null then return 'invalid'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tf-forum-'||p_kind,0));
  delete from public.tf_forum_event_guard where kind=p_kind and happened_at < n-interval '24 hours';
  if p_kind='comment' and exists(
    select 1 from public.tf_forum_event_guard where kind='comment' and key_hash=p_key and happened_at >= n-interval '10 minutes'
  ) then return 'duplicate'; end if;
  if (select count(*) from public.tf_forum_event_guard where kind=p_kind
      and peer_hash=p_peer and happened_at>=n-interval '1 hour') >= (case when p_kind='comment' then 4 else 30 end)
    or (select count(*) from public.tf_forum_event_guard where kind=p_kind and happened_at>=n-interval '1 hour')
      >= (case when p_kind='comment' then 18 else 500 end)
  then return 'limited'; end if;
  insert into public.tf_forum_event_guard(kind,peer_hash,key_hash) values(p_kind,p_peer,p_key);
  return 'ok';
end $$;

create or replace function public.tf_forum_read_likes(p_post text,p_voter text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('count',count(*),'liked',coalesce(bool_or(voter_hash=p_voter),false))
  from public.tf_forum_like where post_id=p_post
$$;

create or replace function public.tf_forum_set_like(p_post text,p_voter text,p_liked boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_post is null or p_post!~'^[a-z0-9]+(-[a-z0-9]+)*$' or length(p_post)>120
     or p_voter is null or p_voter!~'^[0-9a-f]{64}$' or p_liked is null then
    raise exception 'Invalid vote';
  end if;
  if p_liked then
    insert into public.tf_forum_like(post_id,voter_hash) values(p_post,p_voter) on conflict do nothing;
  else
    delete from public.tf_forum_like where post_id=p_post and voter_hash=p_voter;
  end if;
  return public.tf_forum_read_likes(p_post,p_voter);
end $$;

revoke all on function public.tf_forum_try_event(text,text,text) from public, anon, authenticated;
revoke all on function public.tf_forum_read_likes(text,text) from public, anon, authenticated;
revoke all on function public.tf_forum_set_like(text,text,boolean) from public, anon, authenticated;
grant execute on function public.tf_forum_try_event(text,text,text) to service_role;
grant execute on function public.tf_forum_read_likes(text,text) to service_role;
grant execute on function public.tf_forum_set_like(text,text,boolean) to service_role;
