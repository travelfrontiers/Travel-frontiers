import type { NextRequest } from "next/server";
import { crmConfig, failure, payload, privateJson, uuid, CrmError } from "@/lib/crm-office-api";
import { prepareShare, revokeShare, shareList } from "@/lib/crm-travel-document-shares";
export const runtime="nodejs";
export async function GET(request:NextRequest){
  try{const config=await crmConfig(request);const id=request.nextUrl.searchParams.get("tripId");if(!uuid(id))throw new CrmError("Viagem inválida.");return privateJson({shares:await shareList(config,id)});}catch(error){return failure(error);}
}
export async function POST(request:NextRequest){
  try{const config=await crmConfig(request);const data=await payload(request);
    if(data.action==="prepare")return privateJson(await prepareShare(config,data));
    if(data.action==="revoke"&&uuid(data.tripId)&&uuid(data.id)){await revokeShare(config,data.tripId,data.id);return privateJson({revoked:true});}
    throw new CrmError("Operação inválida.");
  }catch(error){return failure(error);}
}
