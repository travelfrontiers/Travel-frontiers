import type {OpenTarget} from "./crm-office-types";
export type DashboardPayment={id:string;trip_id:string;due_on:string;amount_remaining:number;currency:string;destination:string|null;reference:string|null};
export type DashboardProposal={id:string;title:string;trip_id:string|null;lead_id:string|null;valid_until:string;destination:string|null;client_name:string|null};
export type DashboardData={contacts?:{events:import("./crm-customer-events").CustomerEvent[];partial:boolean}|null;business?:import("./crm-business").BusinessData|null;today:string;payments:DashboardPayment[]|null;proposals:DashboardProposal[]|null};
export const contactTask="Pós-viagem · cliente pediu contacto";
export function showCustomerEvent(tab:string,trip:{status:string;archived_at:string|null},tasks:{title:string}[]){
  return !trip.archived_at&&trip.status!=="cancelled"&&(tab==="posttrip"?!tasks.some(t=>t.title===contactTask):trip.status!=="completed");
}
export type DashboardPriority={id:string;date:string|null;title:string;detail:string;kind:"payment"|"booking"|"checkin"|"task"|"followup"|"proposal"|"document"|"travel";target:OpenTarget};
export type PaymentGroup={trip_id:string;date:string;currency:string;cents:number;destination:string|null;reference:string|null};
export function groupPayments(payments:DashboardPayment[]):PaymentGroup[]{
 const groups=new Map<string,PaymentGroup>();
 for(const p of payments){
  const key=p.trip_id+"|"+p.due_on+"|"+p.currency;
  const cents=Math.round(Number(p.amount_remaining)*100);
  if(!Number.isFinite(cents)||cents<=0)continue;
  const previous=groups.get(key);
  if(previous)previous.cents+=cents;
  else groups.set(key,{trip_id:p.trip_id,date:p.due_on,currency:p.currency,cents,destination:p.destination,reference:p.reference});
 }
 return [...groups.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.trip_id.localeCompare(b.trip_id)||a.currency.localeCompare(b.currency));
}
export function totalsByCurrency(groups:PaymentGroup[]):[string,number][]{
 const totals=new Map<string,number>();
 for(const g of groups)totals.set(g.currency,(totals.get(g.currency)||0)+g.cents);
 return [...totals.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
}
export function priorityBucket(date:string|null,today:string,weekEnd:string):"overdue"|"today"|"week"|"later"|"undated"{
 return date===null?"undated":date<today?"overdue":date===today?"today":date<=weekEnd?"week":"later";
}
