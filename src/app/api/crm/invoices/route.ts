import type { NextRequest } from "next/server";
import { crmConfig, CrmError, failure, payload, privateJson, rpc, uuid } from "@/lib/crm-office-api";
import { emailRest } from "@/lib/crm-email-context";
import { invoiceClients, invoiceFileColumns, invoiceLocked, invoiceOwner, invoiceTrip, type InvoiceFile } from "@/lib/crm-invoice";
import { nasIdPattern } from "@/lib/crm-nas-storage";
import { invoiceMessage } from "@/lib/crm-invoice-template";

export const runtime = "nodejs";

type SendHistory = { state: string; occurred_at: string; attachments: {invoice_id?:string}[] };

export async function GET(request: NextRequest) {
  try {
    const config = await crmConfig(request);
    const trip = await invoiceTrip(config,request.nextUrl.searchParams.get("trip_id"));
    const [clients, files, history] = await Promise.all([
      invoiceClients(config,trip),
      emailRest<InvoiceFile[]>(config,"crm_drive_files",{
        select:invoiceFileColumns,trip_id:"eq."+trip.id,invoice_client_id:"not.is.null",order:"created_at.desc,id",
      }),
      emailRest<SendHistory[]>(config,"crm_emails",{
        select:"state,occurred_at,attachments",trip_id:"eq."+trip.id,template_key:"eq.invoice",direction:"eq.out",order:"occurred_at.desc,id",
      }),
    ]);
    const latest = new Map<string,{state:string;at:string}>();
    for (const entry of history) for (const file of entry.attachments) {
      if (file.invoice_id && !latest.has(file.invoice_id)) latest.set(file.invoice_id,{state:entry.state,at:entry.occurred_at});
    }
    return privateJson({
      locked:invoiceLocked(trip),
      clients:clients.map(client=>({...client,message:invoiceMessage(client.full_name,trip.destination,trip.reference)})),
      files:files.map(file=>({id:file.id,drive_file_id:file.drive_file_id,file_name:file.file_name,
        clientId:file.invoice_client_id,latest:latest.get(file.id)??null})),
    });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  try {
    const config = await crmConfig(request);
    const data = await payload(request);
    const trip = await invoiceTrip(config,data.tripId);
    if (invoiceLocked(trip)) throw new CrmError("Esta viagem está arquivada ou cancelada.",409);
    if (!uuid(data.fileId) || typeof data.storageId!=="string" || !nasIdPattern.test(data.storageId)
      || typeof data.sha256!=="string" || !/^[0-9a-f]{64}$/.test(data.sha256)) {
      throw new CrmError("Escolhe um PDF já guardado no NAS.");
    }
    const client = await invoiceOwner(config,trip,data.clientId);
    const query = {id:"eq."+data.fileId,trip_id:"eq."+trip.id,drive_file_id:"eq."+data.storageId,mime_type:"eq.application/pdf"};
    const [existing] = await emailRest<InvoiceFile[]>(config,"crm_drive_files",{...query,select:invoiceFileColumns,limit:"1"});
    if (!existing) throw new CrmError("O PDF não está associado a esta viagem.",404);
    if (existing.invoice_client_id) {
      if (existing.invoice_client_id!==client.id || existing.invoice_sha256!==data.sha256) {
        throw new CrmError("Este PDF já está associado a uma fatura. Atualiza os documentos.",409);
      }
      return privateJson({file:existing});
    }
    // Update only the existing association. Do not copy, rename or rewrite the NAS file.
    const response = await fetch(config.url+"/rest/v1/crm_drive_files?"+new URLSearchParams({
      ...query,invoice_client_id:"is.null",select:invoiceFileColumns,
    }),{
      method:"PATCH",headers:{...config.headers,Prefer:"return=representation"},cache:"no-store",
      body:JSON.stringify({invoice_client_id:client.id,invoice_sha256:data.sha256}),
    });
    if (response.status===409) throw new CrmError("Este PDF já está guardado como fatura nesta viagem.",409);
    if (!response.ok) throw new CrmError("Não foi possível marcar o documento como fatura.",502);
    const [file] = await response.json() as InvoiceFile[];
    if (!file) throw new CrmError("O documento mudou. Atualiza a ficha e tenta novamente.",409);
    return privateJson({file});
  } catch (error) { return failure(error); }
}


export async function PATCH(request: NextRequest) {
  try {
    const config = await crmConfig(request);
    const data = await payload(request);
    if (!uuid(data.tripId) || !uuid(data.fileId) || !uuid(data.expectedClientId) || !uuid(data.clientId)) {
      throw new CrmError("Escolhe o cliente correto da fatura.");
    }
    const file = await rpc<InvoiceFile>(config,"crm_reassign_invoice_client",{
      p_trip_id:data.tripId,p_file_id:data.fileId,p_expected_client_id:data.expectedClientId,p_client_id:data.clientId,
    });
    return privateJson({file});
  } catch (error) { return failure(error); }
}
