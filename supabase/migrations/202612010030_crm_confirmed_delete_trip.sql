begin;

-- Keep the ordinary guarded delete. Preserve a restricted recovery snapshot.
create table public.crm_deleted_trip_finance_backup (
 trip_id uuid primary key,
 deleted_at timestamptz not null default now(),
 snapshot jsonb not null
);
alter table public.crm_deleted_trip_finance_backup enable row level security;
revoke all on public.crm_deleted_trip_finance_backup from public,anon,authenticated,service_role;

create or replace function public.crm_keep_commission_movement()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='DELETE' and current_setting('crm.confirmed_trip_deletion',true)=old.trip_id::text
    and exists(select 1 from public.crm_deleted_trip_finance_backup where trip_id=old.trip_id)
 then return old; end if;
 if old.kind in('commission_payment','commission_refund') then raise exception 'commission_movement_locked'; end if;
 if tg_op='UPDATE' and new.kind in('commission_payment','commission_refund') then raise exception 'commission_movement_locked'; end if;
 return case when tg_op='DELETE' then old else new end;
end; $$;
revoke all on function public.crm_keep_commission_movement() from public,anon,authenticated;

create or replace function public.crm_guard_record_deletion()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_table_name='crm_leads' then
   if exists(select 1 from public.crm_trips where lead_id=old.id)
      or exists(select 1 from public.crm_proposals where lead_id=old.id) then
      raise exception 'lead_has_links';
   end if;
 elsif exists(select 1 from public.crm_payment_schedule where trip_id=old.id)
   or exists(select 1 from public.crm_payment_receipts where trip_id=old.id)
   or exists(select 1 from public.crm_trip_finance where trip_id=old.id and (commission_snapshot is not null or manual_commission_amount is not null))
   or exists(select 1 from public.crm_trip_discounts where trip_id=old.id)
   or exists(select 1 from public.crm_commission_reviews where trip_id=old.id) then
   raise exception 'trip_has_finance';
 end if;
 return old;
end; $$;
revoke all on function public.crm_guard_record_deletion() from public,anon,authenticated;

create function public.crm_confirmed_delete_trip(p_trip_id uuid,p_confirmation text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare tr public.crm_trips%rowtype;
begin
 select * into tr from public.crm_trips where id=p_trip_id for update;
 if not found then raise exception 'trip_not_found'; end if;
 if p_confirmation is distinct from coalesce(nullif(btrim(tr.reference),''),'APAGAR') then
   raise exception 'invalid_delete_confirmation';
 end if;
 perform 1 from public.crm_trip_finance where trip_id=p_trip_id for update;
 perform 1 from public.crm_payment_receipts where trip_id=p_trip_id for update;
 perform 1 from public.crm_payment_schedule where trip_id=p_trip_id for update;
 perform 1 from public.crm_trip_discounts where trip_id=p_trip_id for update;
 perform 1 from public.crm_commission_reviews where trip_id=p_trip_id for update;
 insert into public.crm_deleted_trip_finance_backup(trip_id,snapshot) values(p_trip_id,jsonb_build_object(
   'trip',to_jsonb(tr),
   'finance',(select to_jsonb(f) from public.crm_trip_finance f where f.trip_id=p_trip_id),
   'receipts',coalesce((select jsonb_agg(to_jsonb(r)) from public.crm_payment_receipts r where r.trip_id=p_trip_id),'[]'::jsonb),
   'schedule',coalesce((select jsonb_agg(to_jsonb(s)) from public.crm_payment_schedule s where s.trip_id=p_trip_id),'[]'::jsonb),
   'discounts',coalesce((select jsonb_agg(to_jsonb(d)) from public.crm_trip_discounts d where d.trip_id=p_trip_id),'[]'::jsonb),
   'commission_reviews',coalesce((select jsonb_agg(to_jsonb(c)) from public.crm_commission_reviews c where c.trip_id=p_trip_id),'[]'::jsonb),
   'services',coalesce((select jsonb_agg(to_jsonb(s)) from public.crm_trip_services s where s.trip_id=p_trip_id),'[]'::jsonb),
   'document_links',coalesce((select jsonb_agg(to_jsonb(d)) from public.crm_drive_files d where d.trip_id=p_trip_id),'[]'::jsonb),
   'tasks',coalesce((select jsonb_agg(to_jsonb(t)) from public.crm_trip_tasks t where t.trip_id=p_trip_id),'[]'::jsonb),
   'travelers',coalesce((select jsonb_agg(to_jsonb(c)) from public.crm_trip_clients c where c.trip_id=p_trip_id),'[]'::jsonb)
 ));
 perform set_config('crm.confirmed_trip_deletion',p_trip_id::text,true);
 delete from public.crm_commission_reviews where trip_id=p_trip_id;
 delete from public.crm_trip_discounts where trip_id=p_trip_id;
 delete from public.crm_payment_receipts where trip_id=p_trip_id;
 delete from public.crm_payment_schedule where trip_id=p_trip_id;
 delete from public.crm_trip_finance where trip_id=p_trip_id;
 delete from public.crm_trips where id=p_trip_id;
 if not found then raise exception 'trip_not_found'; end if;
 perform set_config('crm.confirmed_trip_deletion','',true);
 return true;
end; $$;
revoke all on function public.crm_confirmed_delete_trip(uuid,text) from public,anon,authenticated;
grant execute on function public.crm_confirmed_delete_trip(uuid,text) to service_role;
commit;
