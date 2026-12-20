-- Keep linked messages even if a reply arrives between confirmation and deletion.
alter table public.crm_emails drop constraint crm_emails_lead_id_fkey,
 add constraint crm_emails_lead_id_fkey foreign key (lead_id) references public.crm_leads(id) on delete restrict;
alter table public.crm_trip_services add column commission_paid_on date;

create or replace function public.crm_record_service_finance()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.crm_trip_services;
begin
 if tg_op='DELETE' then s:=old; else s:=new; end if;
 if s.finance_version=0 then return null; end if;
 insert into public.crm_service_finance_history(trip_id,service_id,action,snapshot)
 values(s.trip_id,s.id,case when tg_op='DELETE' then 'removed' else 'updated' end,
  jsonb_build_object('title',s.title,'service_status',s.service_status,'version',s.finance_version,
   'sale_price',s.sale_price,'net_cost',s.net_cost,'service_commission',s.service_commission,'service_adjustment',s.service_adjustment,
   'finance_currency',s.finance_currency,'finance_basis',s.finance_basis,'finance_quantity',s.finance_quantity,
   'commission_paid_on',s.commission_paid_on,'commission_method',s.commission_method,'finance_source',s.finance_source));
 return null;
end; $$;

create or replace function public.crm_save_service_finance(p_id uuid,p_trip_id uuid,p_version integer,p_data jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.crm_trip_services;
begin
 perform 1 from public.crm_trips where id=p_trip_id and archived_at is null for update;
 if not found then raise exception 'trip_not_found'; end if;
 select * into s from public.crm_trip_services where id=p_id and trip_id=p_trip_id for update;
 if not found then raise exception 'service_not_found'; end if;
 if s.finance_version is distinct from p_version then raise exception 'finance_stale_version'; end if;
 update public.crm_trip_services
 set commission_paid_on=case
       when s.service_type <> 'insurance' or p_data->>'service_status' <> 'completed' then null
       when p_data ? 'commission_paid_on' then (p_data->>'commission_paid_on')::date
       else s.commission_paid_on end,
     service_status=p_data->>'service_status',sale_price=(p_data->>'sale_price')::numeric,
     net_cost=(p_data->>'net_cost')::numeric,service_commission=(p_data->>'service_commission')::numeric,
     service_adjustment=(p_data->>'service_adjustment')::numeric,finance_currency=p_data->>'finance_currency',
     finance_basis=p_data->>'finance_basis',finance_quantity=(p_data->>'finance_quantity')::integer,
     commission_method=p_data->>'commission_method',finance_source=p_data->>'finance_source',
     finance_version=finance_version+1,updated_at=now()
 where id=p_id;
end; $$;

-- Daily 09:00 UTC job with a one-hour buffer.
create or replace function public.crm_claim_checkin_reminders(p_token uuid)
returns table(id uuid, title text, trip_id uuid, destination text, due_at timestamptz)
language sql security definer set search_path=public,pg_temp as $$
 with selected as (
  select task.id from public.crm_trip_tasks task
  join public.crm_trips trip on trip.id=task.trip_id
  join public.crm_trip_services service on service.id=task.source_service_id
  where not task.completed and task.reminder_sent_at is null and (task.due_at<=now() or (
    task.due_at<=now()+interval '25 hours' and
    coalesce(service.departure_at,service.starts_on::timestamp at time zone 'Europe/Lisbon')<=now()+interval '25 hours'
   ))
   and (task.reminder_claimed_at is null or task.reminder_claimed_at < now()-interval '30 minutes')
   and trip.archived_at is null and trip.status in ('planning','confirmed','travelling') and coalesce(service.booking->>'status','pending') <> 'cancelled'
   and (service.departure_at>now() or
     (service.departure_at is null and service.starts_on >= (now() at time zone 'Europe/Lisbon')::date))
  order by task.due_at,task.id limit 50 for update of task skip locked
 ), claimed as (
  update public.crm_trip_tasks task set reminder_claimed_at=now(),reminder_claim_token=p_token
  from selected where task.id=selected.id returning task.*
 )
 select claimed.id,claimed.title,claimed.trip_id,trip.destination,claimed.due_at
 from claimed join public.crm_trips trip on trip.id=claimed.trip_id;
$$;
