import assert from "node:assert/strict";
import {buildBilling,parseBillingCents,type BillingClient,type BillingState} from "../src/lib/crm-billing";
import type {FinanceDetail,Receipt} from "../src/lib/crm-finance";
import type {SplitSettings} from "../src/lib/crm-payment-split";
const ids=["cliente-a","cliente-b","cliente-c"];
const clients:BillingClient[]=ids.map((id,i)=>({id,full_name:["Cliente A","Cliente B","Cliente C"][i],nif:["NIF-A","NIF-B","NIF-C"][i]}));
const receipt=(id:string,amount:number,payer_id:string|null,kind:Receipt["kind"]="customer_payment")=>({id,amount,payer_id,kind}) as Receipt;
const split:SplitSettings={revision:3,currency:"EUR",quotas:{[ids[0]]:40000,[ids[1]]:40000,[ids[2]]:40000},receipts:{shared:{kind:"customer_payment",shares:{[ids[1]]:20000,[ids[2]]:10000}}}};
const confirmed: BillingState={revision:1,currency:"EUR",amounts:{[ids[0]]:20000,[ids[1]]:0,[ids[2]]:0}};
const detail={summary:{currency:"EUR",version:7,traveler_id:ids[0],traveler_ids:ids,status:"confirmed"},traveler_count:3,
 receipts:[receipt("first",200,ids[0]),receipt("second",300,ids[0]),receipt("shared",300,null),receipt("partial",25,null),receipt("refund",20,ids[2],"customer_refund"),receipt("commission",9000,null,"commission_payment")]} as unknown as FinanceDetail;
assert.equal(buildBilling(detail,split,clients,confirmed).text,null);
assert.equal(buildBilling(detail,split,clients,confirmed).unassigned,2500);
detail.receipts=detail.receipts.filter(r=>r.id!=="partial");
const a=buildBilling(detail,split,clients,confirmed);
assert.deepEqual(a.rows.map(r=>[r.paid,r.invoiced,r.pending]),[[50000,20000,30000],[20000,0,20000],[8000,0,8000]]);
assert.equal(a.total,58000);
assert.deepEqual(a.text?.replaceAll(/\s€/g," €").split("\n"),[
 "Fatura de 300,00 € para Cliente A (NIF: NIF-A)",
 "Fatura de 200,00 € para Cliente B (NIF: NIF-B)",
 "Fatura de 80,00 € para Cliente C (NIF: NIF-C)",
]);
assert.equal(buildBilling(detail,split,clients,{...confirmed,amounts:{[ids[0]]:0}}).text,null);
assert.equal(buildBilling(detail,split,clients.map((c,i)=>i===1?{...c,nif:null}:c),confirmed).text,null);
assert.equal(buildBilling(detail,split,clients,{...confirmed,amounts:{...confirmed.amounts,[ids[0]]:55500}}).text,null);
assert.equal(buildBilling(detail,split,clients,{...confirmed,currency:"USD"}).text,null);
assert.equal(buildBilling(detail,split,clients,{...confirmed,amounts:{[ids[0]]:50000,[ids[1]]:20000,[ids[2]]:8000}}).text,null);
assert.equal(buildBilling(detail,split,clients,{...confirmed,amounts:{...confirmed.amounts,[ids[0]]:50000}}).text?.split("\n").length,2);
assert.equal(buildBilling({...detail,summary:{...detail.summary,status:"cancelled"}},split,clients,confirmed).text,null);
assert.equal(buildBilling({...detail,traveler_count:2,summary:{...detail.summary,traveler_ids:[ids[0]]},receipts:[receipt("unknown",30,null)]},split,[clients[0]],confirmed).unassigned,3000);
assert.equal(buildBilling({...detail,traveler_count:1,summary:{...detail.summary,traveler_ids:[ids[0]]},receipts:[receipt("unknown",230,null)]},split,[clients[0]],confirmed).rows[0].pending,3000);
assert.equal(parseBillingCents("32,55"),3255);assert.equal(parseBillingCents("0"),0);
assert.equal(parseBillingCents(""),null);assert.equal(parseBillingCents("-2"),null);
console.log("Passou: três clientes, sinal já faturado, divisão, reembolso, comissão excluída e bloqueios seguros.");
