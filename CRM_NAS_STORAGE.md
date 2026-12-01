# CRM NAS document storage — migration
Status: foundation only; do not merge until the NAS connection and full document workflows are verified.

## Architecture
Keep the existing CRM on Vercel and metadata/relationships in Supabase. Store document bytes on a dedicated NAS share, never expose SMB/WebDAV or the gateway publicly. Browser transfers files directly over private Tailscale HTTPS; CRM authenticates the existing Studio user and issues short-lived, operation-specific signed tickets. Vercel does not contact the tailnet or proxy file bytes. Test Chrome and iPhone Safari (local network access/CORS) before enabling writes. No shared administrator token in browser. No new external service/account.

## Inventory on main
- src/components/crm-drive-documents.tsx and src/app/api/crm/drive/route.ts: client/trip attachments, unlink, associated proposal documents.
- src/components/crm-trip-insurance.tsx: linked policy OCR and reference extraction, booking.drive_url links.
- src/components/crm-document-scanner.tsx: Drive picker for document scanning; scanning must still work without retaining identity originals.
- src/components/crm-email-panel.tsx and src/lib/crm-email-context.ts: attached proposal PDF and email documents; preserve size checks and existing email sending workflow.
- src/components/crm-proposals.tsx and src/app/api/crm/proposals/route.ts: versions and associated proposal PDFs.
- src/components/crm-commission-review.tsx, src/components/crm-payments.tsx: financial evidence links and foreign keys, preserve linked evidence and reconciliation.
- src/lib/crm-booking-details.ts and src/lib/crm-trip-services.ts: legacy booking.drive_url fields and validation.
- crm_drive_files, crm_trip_proposal_documents, finance views and migrations: existing document IDs and links are not disposable.

## Foundation
Gateway under nas/crm-files/. It stores a PDF/JPEG/PNG (up to 20 MiB) under a server-assigned UUID, verifies a signed ticket and expected byte count/type, never exposes filesystem paths, does not overwrite existing data. The initial gateway is not yet a replacement for the CRM file UI. Its health endpoint exposes no customer data. Files mount only a dedicated CRM share. Use a unique random signing key held only on NAS and Vercel. No secrets or real NAS hostname in this public repository.

## Migration sequence
1. Deploy gateway behind Tailscale Serve; verify access from MacBook and iPhone and rejection with Tailscale disconnected. Verify TLS, browser cross-origin access, unauthorized writes and read rejection.
2. Add provider-aware file metadata and server-issued upload/download tickets (validate Studio identity, entity, association and scope; finalize association only after a signed storage receipt). Keep stable existing document row IDs and preserve foreign keys. Add authenticated CRM download action; avoid raw permanent file URLs. Use upload idempotency, orphan cleanup review, hash validation and no implicit deletion.
3. Replace upload, picker and open actions, including proposal versions, insurance policies, commission evidence, email attachments and OCR. Keep local device selection; optional NAS selection only within scoped CRM documents. Don't store identity scans automatically if the CRM previously retained only extracted metadata.
4. Feature-flag NAS writes; legacy Drive reads still work. Test with synthetic records; verify cross-device access, max size, retries, disconnected/offline errors, unauthorized access, duplicate and corrupted upload, OCR, proposal sending, insurance references and financial evidence.
5. Inventory legacy linked Drive files, copy authorized content to NAS, verify sizes and SHA-256, reconcile each metadata association. Keep originals and legacy IDs; do not delete or revoke Drive access until all records are checked and owner explicitly approves retirement. Unavailable originals must be reported, not silently skipped.
6. Back up files and metadata separately, verify restoration. Keep a separate encrypted off-NAS backup. Configure clear offline behavior: CRM remains usable but document operations fail explicitly without Tailscale/NAS, no silent fallback to Drive. Roll back by feature flag before final cutover.

## Organised storage (layout 2)
The NAS data mount contains `Viagens/<reference - destination>` and `Clientes/<name>`. Folder creation occurs on first document. A persisted internal entity-to-folder mapping keeps the folder stable across title changes; duplicate names are disambiguated. A protected `.objects` directory provides a stable UUID-based hard link for new uploads; the user-facing named hard link shares the same data blocks. The old UUID files in the root are retained and still readable. On authenticated CRM page load, a private, signed, idempotent migration links existing NAS files into their correct folders without moving originals. No Google Drive files are migrated by this step. Do not remove internal storage or rename/move the named links manually. Backups must preserve hard links or account for duplicate copies. Upgrade `server.mjs` in the NAS Docker project, retaining the current data mount and signing key. The v1 service remains compatible until replaced, but cannot create named folders.

## Legacy Drive migration
The authenticated CRM exposes a temporary migration panel when linked legacy documents remain. It reuses the existing Google OAuth drive.file scope; originals inaccessible under that scope are reported, not deleted. Downloads happen in the owner's browser; signed NAS receipts and read-back SHA-256 verification precede a conditional update of only crm_drive_files.drive_file_id, leaving stable primary keys and proposal/payment/commission associations unchanged. Migrated UUIDs are deterministically derived from original Drive IDs so old booking links can resolve to the migrated record. Existing links not associated with crm_drive_files remain on Drive and require a separate inventory. An interrupted upload before association may leave a recoverable NAS copy; the deterministic ID prevents repeated duplicate uploads and the original association remains untouched. No original files are deleted. Do not remove Google integration until exceptions and standalone booking URLs are reconciled.
