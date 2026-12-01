import {supabaseAdminConfig} from "@/lib/crm-api";
import {rows} from "@/lib/crm-office-api";
import {addDays,lisbonDay} from "@/lib/crm-calendar";
import {buildActions,makeMessage,includeNewPayments} from "@/lib/crm-operations-engine.mjs";
type Config=NonNullable<ReturnType<typeof supabaseAdminConfig>>;
const bucket="crm-payment-reminder-deliveries";
export async function operationsSnapshot(db:Config){
 const now=new Date().toISOString(),today=lisbonDay(now);
 const [payments,leads,proposals,trips,tasks,services]=await Promise.all([
 rows(db,"crm_payment_deadlines",new URLSearchParams({select:"id,trip_id,due_on,amount_remaining,currency,destination",status:"neq.cancelled",archived_at:"is.null",amount_remaining:"gt.0",due_on:"lte."+addDays(today,7),order:"id"})),
 rows(db,"crm_leads",new URLSearchParams({select:"id,status,archived_at,follow_up_date,destination",order:"id"})),
 rows(db,"crm_proposals_overview",new URLSearchParams({select:"id,status,trip_id,lead_id,current_version,valid_until,destination",status:"eq.sent",valid_until:"lte."+addDays(today,2),order:"id"})),
 rows(db,"crm_trips",new URLSearchParams({select:"id,status,archived_at,destination",order:"id"})),
 rows(db,"crm_trip_tasks",new URLSearchParams({select:"id,trip_id,title,completed,due_at,source_service_id",completed:"eq.false",due_at:"lt."+addDays(today,4)+"T00:00:00Z",order:"id"})),
 rows(db,"crm_trip_services",new URLSearchParams({select:"id,trip_id,service_type,starts_on,departure_at,booking",service_type:"eq.flight",order:"id"}))
 ]);
 const actions=buildActions({today,now,payments,leads,proposals,trips,tasks,services});
 return {version:1,generatedAt:now,today,timeZone:"Europe/Lisbon",actions};
}
const object=(db:Config,name:string)=>db.url+"/storage/v1/object/"+bucket+"/"+name+".json";
async function errorText(r:Response){const b=await r.json().catch(()=>({}));return String(b.error||"")+" "+String(b.message||"");}
async function claim(db:Config,name:string,payments:string[]=[]){
 const insert=()=>fetch(object(db,name),{method:"POST",headers:{...db.headers,"x-upsert":"false"},body:JSON.stringify({name,payments}),cache:"no-store"});
 let r=await insert(),e=r.ok?"":await errorText(r);
 if(/bucket.*not found|NoSuchBucket/i.test(e)){
  const created=await fetch(db.url+"/storage/v1/bucket",{method:"POST",headers:db.headers,body:JSON.stringify({id:bucket,name:bucket,public:false,allowed_mime_types:["application/json"]})});
  if(!created.ok&&!/already exists|duplicate/i.test(await errorText(created)))throw Error("bucket");
  r=await insert();e=r.ok?"":await errorText(r);
 }
 if(r.ok)return true;
 if(r.status===409||/already exists|duplicate/i.test(e))return false;
 throw Error("claim");
}
async function deliveryRecord(db:Config,name:string):Promise<{payments?:string[]}|null>{
 const r=await fetch(db.url+"/storage/v1/object/authenticated/"+bucket+"/"+name+".json",{headers:db.headers,cache:"no-store"});
 if(r.ok){const record=await r.json();if(!record||typeof record!=="object")throw Error("delivery_record");return record;}
 const e=await errorText(r);
 if(r.status===404||/not found|NoSuchBucket|NoSuchKey/i.test(e))return null;
 throw Error("delivery_lookup");
}
async function exists(db:Config,name:string){return (await deliveryRecord(db,name))!==null;}
export function operationsConfigured(){return Boolean(process.env.CRM_OPERATIONS_BOT_TOKEN?.trim());}
export async function deliverOperations(db:Config){
 const token=process.env.CRM_OPERATIONS_BOT_TOKEN?.trim(),chat=(process.env.CRM_OPERATIONS_CHAT_ID||process.env.CRM_TELEGRAM_CHAT_ID)?.trim();
 if(!token||!/^\d+:[A-Za-z0-9_-]+$/.test(token)||!chat||!/^[1-9]\d{0,15}$/.test(chat))throw Error("configuration");
 const snapshot=await operationsSnapshot(db),day=snapshot.today,name="ops-"+day;
 if(await exists(db,name+"-sent"))return {sent:0,alreadyDelivered:true};
 const legacy=await exists(db,day);
 // Read confirmed deliveries only. A changed due date gets a new fingerprint.
 const recent=await Promise.all(Array.from({length:7},(_,i)=>deliveryRecord(db,"ops-"+addDays(day,-i-1)+"-sent")));
 const seen=recent.flatMap(record=>Array.isArray(record?.payments)?record.payments:[]);
 const message=makeMessage(includeNewPayments(snapshot.actions,seen),day,legacy);
 if(!message.count)return {sent:0,actions:0};
 if(!await claim(db,name)){
  if(await exists(db,name+"-sent"))return {sent:0,alreadyDelivered:true};
  throw Error("delivery_uncertain");
 }
 // A network timeout is ambiguous. Retain the claim; do not send twice.
 const response=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,text:message.text,parse_mode:"HTML",link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(10000)});
 const result=await response.json().catch(()=>({})) as {ok?:boolean};
 if(!response.ok||result.ok!==true){
  if(response.status>=400&&response.status<500&&result.ok===false)await fetch(object(db,name),{method:"DELETE",headers:db.headers});
  throw Error("telegram");
 }
 if(!await claim(db,name+"-sent",message.payments)&&!await exists(db,name+"-sent"))throw Error("delivery_marker");
 return {sent:1,actions:message.count,shown:message.shown};
}
