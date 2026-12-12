import { createHash } from "node:crypto";
import { CrmError, uuid } from "@/lib/crm-office-api";
import { emailRest, type EmailConfig } from "@/lib/crm-email-context";
import { emailAddress } from "@/lib/crm-email-recipients";
import { nasIdPattern } from "@/lib/crm-nas-storage";
import { invoiceMaxBytes } from "@/lib/crm-invoice-template";

export type InvoiceTrip = { id: string; client_id: string | null; destination: string | null; reference: string | null; archived_at: string | null; status: string };
export type InvoiceClient = { id: string; full_name: string; email: string | null };
export type InvoiceFile = { id: string; trip_id: string; invoice_client_id: string; invoice_sha256: string; drive_file_id: string; file_name: string; mime_type: string; created_at: string };

export const invoiceFileColumns = "id,trip_id,invoice_client_id,invoice_sha256,drive_file_id,file_name,mime_type,created_at";
export const invoiceLocked = (trip: InvoiceTrip) => Boolean(trip.archived_at || trip.status === "cancelled");

export async function invoiceTrip(config: EmailConfig, tripId: unknown) {
  if (!uuid(tripId)) throw new CrmError("Viagem inválida.");
  const [trip] = await emailRest<InvoiceTrip[]>(config,"crm_trips",{
    select:"id,client_id,destination,reference,archived_at,status",id:"eq."+tripId,limit:"1",
  });
  if (!trip) throw new CrmError("A viagem já não existe.",404);
  return trip;
}

export async function invoiceClients(config: EmailConfig, trip: InvoiceTrip) {
  const [primary, linked] = await Promise.all([
    trip.client_id ? emailRest<InvoiceClient[]>(config,"crm_clients",{id:"eq."+trip.client_id,select:"id,full_name,email",limit:"1"}) : [],
    emailRest<{client:InvoiceClient|null}[]>(config,"crm_trip_clients",{
      trip_id:"eq."+trip.id,select:"client:crm_clients(id,full_name,email)",order:"client_id",
    }),
  ]);
  return [...new Map([...primary,...linked.flatMap(({client})=>client?[client]:[])].map(client=>[client.id,{
    ...client,email:emailAddress(client.email)?client.email.toLowerCase():null,
  }])).values()].sort((a,b)=>a.full_name.localeCompare(b.full_name,"pt"));
}

export async function invoiceOwner(config: EmailConfig, trip: InvoiceTrip, id: unknown) {
  if (!uuid(id)) throw new CrmError("Seleciona o cliente da fatura.");
  const client = (await invoiceClients(config,trip)).find(entry=>entry.id===id);
  if (!client) throw new CrmError("O cliente da fatura já não está associado à viagem.",409);
  return client;
}

export async function invoiceFile(config: EmailConfig, trip: InvoiceTrip, id: unknown, clientId: string) {
  if (!uuid(id)) throw new CrmError("Seleciona a fatura a enviar.");
  const [record] = await emailRest<InvoiceFile[]>(config,"crm_drive_files",{
    select:invoiceFileColumns,trip_id:"eq."+trip.id,id:"eq."+id,invoice_client_id:"eq."+clientId,limit:"1",
  });
  if (!record || record.mime_type!=="application/pdf" || !nasIdPattern.test(record.drive_file_id)) {
    throw new CrmError("A fatura não está guardada para este cliente nesta viagem.",404);
  }
  return record;
}

export function verifyInvoiceBytes(record: InvoiceFile, content: Buffer) {
  if (content.length > invoiceMaxBytes) throw new CrmError("A fatura excede o limite de 3,8 MB.",413);
  if (content.subarray(0,5).toString("ascii") !== "%PDF-" || createHash("sha256").update(content).digest("hex") !== record.invoice_sha256) {
    throw new CrmError("O PDF não coincide com a fatura guardada. Volta a abrir a fatura no CRM.",409);
  }
}
