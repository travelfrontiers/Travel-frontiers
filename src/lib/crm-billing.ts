import { formatMoney, type FinanceDetail } from "./crm-finance";
import { attributed, customerReceipt, travelers, type SplitSettings } from "./crm-payment-split";

export type BillingClient = { id: string; full_name: string; nif: string | null };
export type BillingState = { revision: number; currency: string; amounts: Record<string, number> };
export type BillingRow = { id: string; name: string; hasTaxId: boolean; paid: number; invoiced: number | null; pending: number | null };
export type BillingData = { currency: string; financeVersion: number; splitRevision: number; revision: number;
  rows: BillingRow[]; unassigned: number; archived: boolean; total: number; text: string | null };

const cleanLine = (s: string) => s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g," ").trim();
export const maxBillingCents = 999999999999;
export function parseBillingCents(value:string) {
  const clean=value.trim().replace(",",".");
  if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(clean))return null;
  const [whole,cents=""]=clean.split(".");
  return Number(whole)*100+Number(cents.padEnd(2,"0"));
}
export function buildBilling(detail:FinanceDetail, split:SplitSettings, clients:BillingClient[], saved:BillingState):BillingData {
  const ids = travelers(detail);
  const known = new Map(clients.map(client=>[client.id,client]));
  const paid = new Map<string, number>();
  let unassigned=0;
  for (const receipt of detail.receipts) {
    if (!customerReceipt(receipt)) continue;
    const cents=Math.round(Number(receipt.amount)*100);
    const sign=receipt.kind==="customer_refund"?-1:1;
    const shares=attributed(receipt,split,ids) ?? (ids.length===1 && !receipt.payer_id && !split.receipts[receipt.id] && known.has(ids[0]) ? {[ids[0]]:cents}:null);
    if(!shares) { unassigned+=cents; continue; }
    for(const [id,part] of Object.entries(shares)) {
      if(!part)continue;
      if(!known.has(id)){unassigned+=part;continue;}
      paid.set(id,(paid.get(id)??0)+part*sign);
    }
  }
  const currency=detail.summary.currency;
  const amounts=saved.currency===currency?saved.amounts:{};
  const rows:BillingRow[]=clients.map(c=>{
    const net=paid.get(c.id)??0;
    const invoiced=amounts[c.id]??null;
    return {id:c.id,name:cleanLine(c.full_name),hasTaxId:!!cleanLine(c.nif??""),
      paid:net,invoiced,pending:invoiced===null?(net===0?0:null):Math.max(0,net-invoiced)};
  }).sort((a,b)=>a.name.localeCompare(b.name,"pt",{sensitivity:"base"}));
  const pending = rows.filter(r=>(r.pending??0)>0);
  const archived=Boolean(detail.summary.archived_at||detail.summary.status==="cancelled");
  const blocked=archived||unassigned>0||rows.some(r=>r.paid<0 || (r.invoiced??0)>r.paid || r.pending===null || ((r.pending??0)>0&&(!r.name||!r.hasTaxId)));
  return {currency,financeVersion:detail.summary.version,splitRevision:split.revision,revision:saved.revision,rows,archived,unassigned,
    total:pending.reduce((s,r)=>s+r.pending!,0),
    text:blocked||!pending.length?null:pending.map(r=>`Fatura de ${formatMoney(r.pending!/100,currency)} para ${r.name} (NIF: ${cleanLine(known.get(r.id)?.nif??"")})`).join("\n"),
  };
}
