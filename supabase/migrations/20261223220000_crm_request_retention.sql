-- Private maintenance only. No PostgREST endpoint, public grants or scheduled deletion here.
create schema if not exists tf_retention;
revoke all on schema tf_retention from public, anon, authenticated;
alter table public.crm_leads add column contact_retention_blocked boolean not null default false;

-- Protect erasures even if the same person also has unlinked web enquiries.
-- Do not retain a second list of deleted email addresses or telephone numbers.
create function tf_retention.prevent_recreation() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.crm_leads l set contact_retention_blocked = true
   where not l.contact_retention_blocked and
     (l.client_id = old.id or (l.client_id is null and (
       lower(nullif(btrim(l.email),'')) = lower(nullif(btrim(old.email),''))
       or nullif(regexp_replace(l.phone,'[^0-9]','','g'),'') =
          nullif(regexp_replace(old.phone,'[^0-9]','','g'),'')
     )));
  return old;
end;
$$;
revoke all on function tf_retention.prevent_recreation() from public, anon, authenticated;
create trigger crm_retention_protect_erasure before delete on public.crm_clients
for each row execute function tf_retention.prevent_recreation();

-- Use a fixed server clock, not a caller-supplied cutoff. Compare anniversaries in Lisbon
-- so month ends, leap years and daylight saving do not shorten the six-month window.
create function tf_retention.cleanup_requests(p_apply boolean default false)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  l public.crm_leads%rowtype;
  local_now timestamp := statement_timestamp() at time zone 'Europe/Lisbon';
  eligible integer := 0;
  removed integer := 0;
  created integer := 0;
  n integer;
  mail text;
  tel text;
begin
  for l in
    select r.* from public.crm_leads r
    where r.status in ('new','quote_preparing','quote_sent','awaiting_reply','lost')
      and (r.follow_up_date is null or r.follow_up_date < local_now::date)
      and (greatest(r.created_at,r.updated_at,r.archived_at,
         (select max(a.created_at) from public.crm_activity a where a.lead_id=r.id)
        ) at time zone 'Europe/Lisbon') + interval '6 months' <= local_now
      and not exists (select 1 from public.crm_trips t where t.lead_id=r.id)
      and not exists (select 1 from public.crm_proposals p where p.lead_id=r.id)
      and not exists (select 1 from public.crm_emails e where e.lead_id=r.id)
    order by r.updated_at, r.id
    limit 500 for update of r skip locked
  loop
    eligible := eligible + 1;
    if p_apply is not true then continue; end if;
    mail := lower(nullif(btrim(l.email),''));
    tel := nullif(btrim(l.phone),'');
    if l.client_id is null and not l.contact_retention_blocked
       and coalesce(mail,'') not like '%@privacy.invalid'
       and lower(btrim(l.full_name)) <> 'cliente removido'
       and (mail is not null or tel is not null)
    then
      -- Existing contacts win. A phone number alone can be shared by a family.
      insert into public.crm_clients(full_name,email,phone,language,source)
      select l.full_name,mail,tel,l.language,'lead'
      where mail is not null or not exists (
        select 1 from public.crm_clients c
        where lower(btrim(c.full_name))=lower(btrim(l.full_name))
          and regexp_replace(c.phone,'[^0-9]','','g')=regexp_replace(tel,'[^0-9]','','g')
      )
      on conflict (lower(btrim(email))) where email is not null and btrim(email) <> '' do nothing;
      get diagnostics n = row_count;
      created := created + n;
    end if;
    -- The lead lock and the existing RESTRICT references keep the check and removal atomic.
    delete from public.crm_leads where id=l.id;
    if not found then raise exception 'request_delete_cancelled'; end if;
    removed := removed + 1;
  end loop;
  return jsonb_build_object('dry_run',p_apply is not true,'eligible',eligible,
                            'deleted',removed,'contacts_created',created);
end;
$$;
revoke all on function tf_retention.cleanup_requests(boolean) from public, anon, authenticated;
