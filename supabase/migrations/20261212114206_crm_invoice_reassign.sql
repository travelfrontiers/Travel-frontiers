begin;

create function public.crm_reassign_invoice_client(
  p_trip_id uuid, p_file_id uuid, p_expected_client_id uuid, p_client_id uuid
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  invoice public.crm_drive_files%rowtype;
begin
  -- Same row lock as the send guard below. A confirmed send and an edit cannot cross.
  select * into invoice from public.crm_drive_files
  where id = p_file_id and trip_id = p_trip_id and invoice_client_id is not null for update;
  if not found then raise exception 'invoice_document_not_found'; end if;
  if invoice.invoice_client_id is distinct from p_expected_client_id then
    raise exception 'invoice_assignment_changed';
  end if;
  if not exists (select 1 from public.crm_trips t
    where t.id=p_trip_id and t.archived_at is null and t.status is distinct from 'cancelled') then
    raise exception 'invoice_trip_locked';
  end if;
  if exists (select 1 from public.crm_emails e where e.template_key='invoice' and e.direction='out'
    and e.state in ('sending','sent','uncertain') and e.attachments->0->>'invoice_id'=p_file_id::text) then
    raise exception 'invoice_already_dispatched';
  end if;
  if p_client_id is null or not (
    exists(select 1 from public.crm_trips t where t.id=p_trip_id and t.client_id=p_client_id) or
    exists(select 1 from public.crm_trip_clients c where c.trip_id=p_trip_id and c.client_id=p_client_id)
  ) then raise exception 'invoice_client_not_linked'; end if;
  update public.crm_drive_files set invoice_client_id=p_client_id
  where id=p_file_id returning * into invoice;
  return to_jsonb(invoice);
end;
$$;
revoke all on function public.crm_reassign_invoice_client(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.crm_reassign_invoice_client(uuid,uuid,uuid,uuid) to service_role;

create function public.crm_invoice_send_owner_guard()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  invoice public.crm_drive_files%rowtype;
begin
  select * into invoice from public.crm_drive_files
  where id=(new.attachments->0->>'invoice_id')::uuid for update;
  if not found or invoice.invoice_client_id is null or invoice.trip_id is distinct from new.trip_id
    or invoice.invoice_client_id is distinct from new.client_id then
    raise exception 'invoice_assignment_changed';
  end if;
  if not exists (select 1 from public.crm_clients c
    where c.id=invoice.invoice_client_id and lower(c.email)=new.recipient) then
    raise exception 'invoice_assignment_changed';
  end if;
  if not exists (select 1 from public.crm_trips t
    where t.id=invoice.trip_id and t.archived_at is null and t.status is distinct from 'cancelled'
      and (t.client_id=invoice.invoice_client_id or exists(select 1 from public.crm_trip_clients c
        where c.trip_id=t.id and c.client_id=invoice.invoice_client_id))) then
    raise exception 'invoice_assignment_changed';
  end if;
  return new;
end;
$$;
revoke all on function public.crm_invoice_send_owner_guard() from public, anon, authenticated;
create trigger crm_invoice_send_owner_guard
  before insert on public.crm_emails
  for each row when (new.template_key='invoice' and new.direction='out')
  execute function public.crm_invoice_send_owner_guard();

notify pgrst,'reload schema';
commit;
