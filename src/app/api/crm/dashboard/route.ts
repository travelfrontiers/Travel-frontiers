import {NextRequest} from "next/server";
import {crmConfig,failure,privateJson,rows} from "@/lib/crm-office-api";
import {addDays,lisbonDay} from "@/lib/crm-calendar";
import type {DashboardPayment,DashboardProposal,DashboardData} from "@/lib/crm-dashboard";
export const runtime="nodejs";
export async function GET(request:NextRequest){try{
 const config=await crmConfig(request),today=lisbonDay(new Date().toISOString());
 const end=addDays(today,7);
 const [payments,proposals]=await Promise.allSettled([
  rows<DashboardPayment>(config,"crm_payment_deadlines",new URLSearchParams({select:"id,trip_id,due_on,amount_remaining,currency,destination,reference",status:"neq.cancelled",archived_at:"is.null",amount_remaining:"gt.0",due_on:"lte."+end,order:"id"})),
  rows<DashboardProposal>(config,"crm_proposals_overview",new URLSearchParams({select:"id,title,trip_id,lead_id,valid_until,destination,client_name",status:"eq.sent",valid_until:"lte."+end,order:"id"}))
 ]);
 const data:DashboardData={today,payments:payments.status==="fulfilled"?payments.value:null,proposals:proposals.status==="fulfilled"?proposals.value:null};
 return privateJson(data);
}catch(cause){return failure(cause);}}
