import type {NextRequest} from "next/server";
import {supabaseAdminConfig} from "@/lib/crm-api";
import {privateJson} from "@/lib/crm-office-api";
import {telegramRequestAuthorized,handleOperationsTelegram} from "@/lib/crm-operations-telegram";
export const runtime="nodejs";
export async function POST(request:NextRequest){
 if(process.env.VERCEL_ENV!=="production"||!telegramRequestAuthorized(request))return privateJson({error:"Unauthorized"},401);
 let update:unknown;
 try{const raw=await request.text();if(raw.length>64000)return privateJson({ignored:true});update=JSON.parse(raw);}catch{return privateJson({ignored:true});}
 const db=supabaseAdminConfig();if(!db)return privateJson({error:"Unavailable"},503);
 try{return privateJson(await handleOperationsTelegram(db,update));}catch{return privateJson({error:"Unable to process command"},502);}
}
