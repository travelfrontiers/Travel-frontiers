import type {NextRequest} from "next/server";
import {timingSafeEqual,createHash} from "node:crypto";
import {supabaseAdminConfig} from "@/lib/crm-api";
import {rpc,dateOnly,privateJson} from "@/lib/crm-office-api";
import {smtpTransport} from "@/lib/crm-mailbox";
import {validEmail} from "@/lib/crm-email-context";
import {inviteToken,tokenHash,mailFor} from "@/lib/crm-post-trip";
export const runtime="nodejs";
export const maxDuration=120;
type Delivery={trip_id:string;destination:string|null;full_name:string;email:string;kind:"invite"|"reminder";expiry:string};
export async function GET(req:NextRequest){
 const hash=(s:string)=>createHash("sha256").update(s).digest();
 const secret=process.env.CRON_SECRET;
 if(!secret||!timingSafeEqual(hash(req.headers.get("authorization")||""),hash("Bearer "+secret)))return privateJson({error:"Acesso não autorizado."},401);
 if(process.env.VERCEL_ENV!=="production"||process.env.CRM_POST_TRIP_ENABLED!=="true")return privateJson({skipped:true});
 const db=supabaseAdminConfig(), start=process.env.CRM_POST_TRIP_START_FROM, key=process.env.CRM_POST_TRIP_TOKEN_SECRET;
 if(!db||!dateOnly(start)||!key||key.length<32)return privateJson({error:"Pós-viagem não configurado."},503);
 let sent=0,skipped=0,review=0;
 try{
  const {smtp,user}=smtpTransport();
  try{
   const jobs=await rpc<Delivery[]>(db,"crm_post_trip_claim",{p_start:start});
   for(const job of jobs){
    let attempted=false;
    const finish=(result:string)=>rpc(db,"crm_post_trip_finish",{p_trip:job.trip_id,p_kind:job.kind,p_result:result});
    try{
     const token=inviteToken(job.trip_id,job.expiry,key);
     if(!validEmail(job.email)||!await rpc<boolean>(db,"crm_post_trip_ready",{p_trip:job.trip_id,p_hash:tokenHash(token),p_kind:job.kind,p_start:start})){
      await finish("skipped");skipped++;continue;
     }
     const message={from:{name:"Travel Frontiers · Tiago Ferreira",address:user},to:{name:job.full_name,address:job.email},...mailFor(job.full_name,job.destination,token,job.kind==="reminder")};
     attempted=true;
     const receipt=await smtp.sendMail(message);
     if(!receipt.accepted.length)throw new Error("not_accepted");
     await finish("sent");sent++;
    }catch{
     // Only release jobs for which no delivery could have started.
     if(!attempted) await finish("skipped").catch(()=>null);
     review++;
    }
   }
  }finally{smtp.close();}
  return privateJson({sent,skipped,review},review?502:200);
 }catch{return privateJson({error:"Não foi possível concluir o pós-viagem."},502);}
}
