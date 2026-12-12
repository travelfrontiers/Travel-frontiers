import {downloadNasFile} from "./crm-nas-client";
import {invoiceMaxBytes} from "./crm-invoice-template";
import type {AuthorizedFetch} from "./crm-office-types";

export type InvoiceDelivery = {
  invoiceId: string; storageId: string; filename: string;
  clientId: string; clientName: string; recipient: string;
  message: {subject: string; body: string};
};
export type InvoiceOutcome = { invoice: InvoiceDelivery } & (
  { state: "sent"; archived: boolean } |
  { state: "failed" | "uncertain"; detail: string }
);

// A refused or uncertain attempt must be reviewed individually, not picked up by “Enviar a todos”.
export function unsentInvoiceFiles<T extends {latest:{state:string}|null}>(files:readonly T[], canSelect:(file:T)=>boolean):T[]{
  return files.filter(file=>file.latest===null&&canSelect(file));
}

const uncertainDetail = "Confirma o envio no Roundcube antes de repetir.";

async function sendInvoice(fetchCrm:AuthorizedFetch,tripId:string,invoice:InvoiceDelivery):Promise<InvoiceOutcome>{
  let submitted=false;
  try{
    const pdf=await downloadNasFile(fetchCrm,invoice.storageId,invoiceMaxBytes);
    const form=new FormData();
    for(const [key,value] of Object.entries({
      scope:"trip",id:tripId,template:"invoice",to:invoice.recipient,invoice_client_id:invoice.clientId,
      invoice_id:invoice.invoiceId,operation_id:crypto.randomUUID(),subject:invoice.message.subject,body:invoice.message.body,
    })) form.set(key,value);
    form.set("file_invoice",pdf);
    submitted=true;
    const response=await fetchCrm("/api/crm/email",{method:"POST",body:form});
    const data=await response.json();
    if(response.ok&&data.sent===true)return {invoice,state:"sent",archived:data.archived===true};
    const detail=typeof data.error==="string"?data.error:"Não foi possível enviar a fatura.";
    if(!response.ok&&(response.status<500||detail.includes("servidor recusou"))){
      return {invoice,state:"failed",detail};
    }
    return {invoice,state:"uncertain",detail:uncertainDetail};
  }catch(error){
    return submitted ? {invoice,state:"uncertain",detail:uncertainDetail} :
      {invoice,state:"failed",detail:error instanceof Error?error.message:"Não foi possível preparar o PDF."};
  }
}

// Each request contains only one reviewed PDF and one reviewed address. The existing email
// endpoint revalidates the trip/client and file hash, and locks duplicate sends in Postgres.
export async function sendInvoiceBatch(
  fetchCrm:AuthorizedFetch,tripId:string,reviewed:readonly InvoiceDelivery[],onProgress?:(done:number,total:number)=>void,
){
  const entries=[...new Map(reviewed.map(entry=>[entry.invoiceId,entry])).values()];
  const outcomes:InvoiceOutcome[]=[];
  for(const entry of entries){
    onProgress?.(outcomes.length,entries.length);
    outcomes.push(await sendInvoice(fetchCrm,tripId,entry));
  }
  onProgress?.(outcomes.length,entries.length);
  return outcomes;
}
