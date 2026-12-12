import type { NextRequest } from "next/server";
import { crmConfig, failure, privateJson } from "@/lib/crm-office-api";
import { emailRest } from "@/lib/crm-email-context";
import { invoiceClients, invoiceFileColumns, invoiceLocked, invoiceTrip, type InvoiceFile } from "@/lib/crm-invoice";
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
