begin;

-- Keep the physical PDF in the existing private NAS store; this is only its association.
alter table public.crm_drive_files
  add column invoice_client_id uuid,
  add column invoice_sha256 text,
  add constraint crm_drive_files_invoice_shape check (
    (invoice_client_id is null and invoice_sha256 is null) or
    (invoice_client_id is not null and trip_id is not null and
     mime_type = 'application/pdf' and left(drive_file_id,4) = 'nas_' and
     invoice_sha256 is not null and invoice_sha256 ~ '^[0-9a-f]{64}$')
  );

create unique index crm_drive_files_invoice_hash_idx
  on public.crm_drive_files(trip_id,invoice_sha256)
  where invoice_client_id is not null;

-- If two sessions confirm at once, only one can reserve a send. Failed sends can be retried;
-- pending and uncertain outcomes must be reconciled before another email goes out.
create unique index crm_emails_invoice_single_send_idx
  on public.crm_emails ((attachments -> 0 ->> 'invoice_id'))
  where template_key = 'invoice' and direction = 'out' and state in ('sending','sent','uncertain');
alter table public.crm_emails add constraint crm_emails_invoice_shape check (
  template_key is distinct from 'invoice' or (
    direction = 'out' and cc is null and jsonb_array_length(attachments) = 1 and
    coalesce(attachments -> 0 ->> 'role','') = 'invoice' and
    coalesce(attachments -> 0 ->> 'invoice_id','') ~ '^[0-9a-f-]{36}$'
  )
);
notify pgrst, 'reload schema';
commit;
