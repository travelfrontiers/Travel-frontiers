import {NextRequest} from "next/server";
import {crmConfig,failure,privateJson,rows} from "@/lib/crm-office-api";
import {addDays,lisbonDay} from "@/lib/crm-calendar";
import type {DashboardPayment,DashboardProposal,DashboardData} from "@/lib/crm-dashboard";
import {confirmationDates, type CommissionMovement, type SaleEvent} from "@/lib/crm-business";
export const runtime="nodejs";
export async function GET(request:NextRequest){try{
 const config=await crmConfig(request),today=lisbonDay(new Date().toISOString());
 const end=addDays(today,7);
 const [payments,proposals,confirmations,receipts,contacts]=await Promise.allSettled([
  rows<DashboardPayment>(config,"crm_payment_deadlines",new URLSearchParams({select:"id,trip_id,due_on,amount_remaining,currency,destination,reference",status:"neq.cancelled",archived_at:"is.null",amount_remaining:"gt.0",due_on:"lte."+end,order:"id"})),
  rows<DashboardProposal>(config,"crm_proposals_overview",new URLSearchParams({select:"id,title,trip_id,lead_id,valid_until,destination,client_name",status:"eq.sent",valid_until:"lte."+end,order:"id"})),
  rows<SaleEvent>(config,"crm_activity",new URLSearchParams({select:"trip_id,created_at,status:details->>status,previous:details->>previous_status",entity_type:"eq.trip",trip_id:"not.is.null","details->>status":"in.(confirmed,travelling,completed)",order:"created_at.asc,id.asc"})),
  rows<CommissionMovement>(config,"crm_payment_receipts",new URLSearchParams({select:"trip_id,paid_on,amount,kind",kind:"in.(commission_payment,commission_refund)",paid_on:"lte."+today,order:"id"})),
  rows<{trip_id:string;submitted_at:string}>(config,"crm_post_trip",new URLSearchParams({select:"trip_id,submitted_at",contact_requested:"eq.true",submitted_at:"not.is.null",order:"submitted_at.desc"}))
 ]);
 const data:DashboardData={today,contacts:contacts.status==="fulfilled"?contacts.value:null,business:confirmations.status==="fulfilled"?{confirmedOn:confirmationDates(confirmations.value),receipts:receipts.status==="fulfilled"?receipts.value:null}:null,payments:payments.status==="fulfilled"?payments.value:null,proposals:proposals.status==="fulfilled"?proposals.value:null};
 return privateJson(data);
}catch(cause){return failure(cause);}}
