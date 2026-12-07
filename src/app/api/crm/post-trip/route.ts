import type {NextRequest} from "next/server";
import {crmConfig, rows, rpc, uuid, payload, failure, privateJson, CrmError} from "@/lib/crm-office-api";
const fields="paused,pause_reason,resumed_on,invited_at,reminded_at,dispatch,claimed_at,submitted_at,service_score,trip_score,liked,improvement,contact_requested";
async function getState(config:Awaited<ReturnType<typeof crmConfig>>,id:string){
 const [trip]=await rows<{status:string;archived_at:string|null;return_date:string|null}>(config,"crm_trips",new URLSearchParams({select:"status,archived_at,return_date",id:"eq."+id}));
 if(!trip)throw new CrmError("A viagem já não existe.",404);
 const [stateRows,pilotRows]=await Promise.all([
  rows(config,"crm_post_trip",new URLSearchParams({select:fields,trip_id:"eq."+id})),
  rows(config,"crm_post_trip_pilot",new URLSearchParams({select:"expires_at,submitted_at,service_score,trip_score,liked,improvement,contact_requested",trip_id:"eq."+id})),
 ]);
 return {trip,state:stateRows[0]??null,pilot:pilotRows[0]??null,automatic:process.env.CRM_POST_TRIP_ENABLED==="true"&&process.env.VERCEL_ENV==="production"};
}
export async function GET(request:NextRequest){
 try{
  const c=await crmConfig(request), id=request.nextUrl.searchParams.get("trip_id");
  if(!uuid(id))throw new CrmError("Viagem inválida.");
  return privateJson(await getState(c,id));
 }catch(e){return failure(e);}
}
export async function POST(request:NextRequest){
 try{
  const c=await crmConfig(request), body=await payload(request);
  if(!uuid(body.trip_id)||typeof body.paused!=="boolean"||typeof body.reason!=="string"||body.reason.length>500)throw new CrmError("Revê os dados da pausa.");
  const old=await getState(c,body.trip_id);
  if(old.trip.status==="cancelled"||old.trip.archived_at)throw new CrmError("Esta viagem está cancelada ou arquivada.",409);
  await rpc(c,"crm_post_trip_pause",{p_trip:body.trip_id,p_paused:body.paused,p_reason:body.reason.trim()});
  return privateJson(await getState(c,body.trip_id));
 }catch(e){return failure(e);}
}
