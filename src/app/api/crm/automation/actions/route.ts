import type {NextRequest} from "next/server";
import {timingSafeEqual,createHash} from "node:crypto";
import {isAuthorizedStudioUser,supabaseAdminConfig} from "@/lib/crm-api";
import {privateJson} from "@/lib/crm-office-api";
import {operationsSnapshot,deliverOperations} from "@/lib/crm-operations";
import {ensureOperationsWebhook} from "@/lib/crm-operations-telegram";
export const runtime="nodejs";
function validIntegration(request:NextRequest){
 const secret=process.env.CRM_OPERATIONS_READ_KEY;
 const value=request.headers.get("authorization")||"";
 if(!secret||secret.length<32||value.length>8192)return false;
 return timingSafeEqual(createHash("sha256").update(value).digest(),createHash("sha256").update("Bearer "+secret).digest());
}
async function authorized(request:NextRequest){return validIntegration(request)||await isAuthorizedStudioUser(request);}
export async function GET(request:NextRequest){
 if(!await authorized(request))return privateJson({error:"Acesso não autorizado."},401);
 const db=supabaseAdminConfig();if(!db)return privateJson({error:"CRM indisponível."},503);
 try{return privateJson(await operationsSnapshot(db));}catch{return privateJson({error:"Consulta incompleta do CRM."},502);}
}
export async function POST(request:NextRequest){
 if(!await authorized(request))return privateJson({error:"Acesso não autorizado."},401);
 if(process.env.VERCEL_ENV!=="production")return privateJson({skipped:true});
 const db=supabaseAdminConfig();if(!db)return privateJson({error:"CRM indisponível."},503);
 try{const result=await deliverOperations(db);const commands=await ensureOperationsWebhook();return privateJson({...result,commands});}catch{return privateJson({error:"Entrega não confirmada. Consulta a configuração do bot ou o estado do envio; não é reenviado automaticamente se o resultado for incerto."},502);}
}
