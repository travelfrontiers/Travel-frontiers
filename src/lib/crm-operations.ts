import {customerEvents} from "./crm-customer-events";
import {showCustomerEvent} from "./crm-dashboard";
import {supabaseAdminConfig} from "@/lib/crm-api";
import {rows} from "@/lib/crm-office-api";
import {addDays,lisbonDay} from "@/lib/crm-calendar";
import {buildActions,makeMessage,includeNewPayments,includeNewPreparations,preparationActions,tripTitle,commandMessage} from "@/lib/crm-operations-engine.mjs";
import {loadFinanceSummaries} from "@/lib/crm-finance-summary";
import {commissionProducts,outstanding,formatMoney,type FinanceSummary} from "@/lib/crm-finance";
import {deliveryTaskId} from "@/lib/crm-reservation-flow";
type Config=NonNullable<ReturnType<typeof supabaseAdminConfig>>;
const bucket="crm-payment-reminder-deliveries";
export async function operationsSnapshot(db:Config,mode:"daily"|"today"|"week"|"payments"|"commissions"="daily"){
 const now=new Date().toISOString(),today=lisbonDay(now);
 const extended=mode!=="daily",allPayments=mode==="payments";
 const [payments,leads,proposals,trips,tasks,services]=await Promise.all([
 rows(db,"crm_payment_deadlines",new URLSearchParams({select:"id,trip_id,due_on,amount_remaining,currency,destination",status:"neq.cancelled",archived_at:"is.null",amount_remaining:"gt.0",...(allPayments?{}:{due_on:"lte."+addDays(today,7)}),order:"id"})),
 rows(db,"crm_leads",new URLSearchParams({select:"id,status,archived_at,follow_up_date,destination",order:"id"})),
 rows(db,"crm_proposals_overview",new URLSearchParams({select:"id,status,trip_id,lead_id,current_version,valid_until,destination",status:"eq.sent",valid_until:"lte."+addDays(today,extended?7:2),order:"id"})),
 rows<{id:string;status:string;archived_at:string|null;destination:string|null;reference:string|null;departure_date:string|null;return_date:string|null}>(db,"crm_trips",new URLSearchParams({select:"id,status,archived_at,destination,reference,departure_date,return_date",order:"id"})),
 rows<{trip_id:string;title:string}>(db,"crm_trip_tasks",new URLSearchParams({select:"id,trip_id,title,completed,due_at,source_service_id",order:"id"})),
 rows(db,"crm_trip_services",new URLSearchParams({select:"id,trip_id,service_type,title,starts_on,departure_at,booking",service_type:"in.(flight,accommodation)",order:"id"}))
 ]);
 const actions=buildActions({today,now,payments,leads,proposals,trips,tasks,services,extended,allPayments});
 const warnings:string[]=[];
 if(mode!=="payments"&&mode!=="commissions"){
   try{
     const updates=await customerEvents(db,today);
     if(updates.partial)warnings.push("Contactos e respostas parcialmente indisponíveis.");
     const byTrip=new Map(trips.map(t=>[t.id,t]));
     for(const e of updates.events){
       const trip=byTrip.get(e.trip_id);
       if(!trip||!showCustomerEvent(e.tab,trip,tasks.filter(t=>t.trip_id===trip.id)))continue;
       const days=Math.round((Date.parse(e.date)-Date.parse(today))/86400000);
       if(days>0||days< -6)continue;
       actions.push({key:e.id,kind:"contact",date:e.date,title:tripTitle(trip),detail:e.title,
         priority:2,stage:"review",days,notify:false,target:{type:"trip",id:trip.id,tab:e.tab},
         url:"https://promo.travelfrontiers.pt/admin/crm?tf_action=trip&tf_id="+encodeURIComponent(trip.id)+"&tf_tab="+e.tab});
     }
   }catch{warnings.push("Não foi possível consultar os contactos.");}
 }
 // Optional preparation/commission queries never prevent the verified payment digest.
 if(mode!=="payments"){
  try{
   const finance=await loadFinanceSummaries(db,new URLSearchParams({select:"*",status:"neq.cancelled",archived_at:"is.null",order:"trip_id"}));
   if(mode==="commissions"||(mode==="daily"&&new Date(today+"T12:00:00Z").getUTCDay()===1)){
    actions.push(...commissionActions(finance,today,mode==="daily"));
   }
   if(mode!=="commissions"){
    try{
     const emails=await rows(db,"crm_emails",new URLSearchParams({select:"trip_id,template_key,state",trip_id:"not.is.null",direction:"eq.out",template_key:"eq.booking",state:"in.(sent,uncertain,sending)",order:"id"}));
     actions.push(...preparationActions({today,now,trips,services,tasks,finance,emails,deliveryIds:Object.fromEntries(trips.map(t=>[t.id,deliveryTaskId(t.id)]))}));
    }catch{warnings.push("Preparação: comunicações indisponíveis; não foram assumidos envios em falta.");}
   }
  }catch{warnings.push("Preparação/comissões: dados indisponíveis; não foram assumidos valores.");}
 }
 actions.sort((a,b)=>a.priority-b.priority||a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
 return {version:2,generatedAt:now,today,timeZone:"Europe/Lisbon",actions,warnings};
}
function commissionActions(finance:FinanceSummary[],today:string,weekly:boolean){
 return finance.flatMap(f=>{
  if(f.archived_at||f.status==="cancelled")return [];

  const discrepancy=f.commission_has_discrepancy===true;
  // Do not call an estimated commission a debt or invent agency payment deadlines.
  if(weekly&&f.status!=="completed")return [];
  const products=commissionProducts(f).filter(p=>(outstanding(p)??0)>0);
  if(!products.length&&!discrepancy)return [];
  const details=products.map(p=>{
   const label=p.id==="reservation"?(f.commission_confirmed!=null?"Reserva (confirmada)":"Reserva (estimada)"):"Seguro adicional (registo CRM)";
   return label+": "+formatMoney(outstanding(p),p.currency)+(f.status==="completed"?" por receber":" previstos após conclusão");
  });
  if(discrepancy)details.push("Divergência de comissão registada. Rever valores na ficha.");
  return [{key:"commission:"+f.trip_id,kind:"commission",date:today,title:tripTitle({id:f.trip_id,destination:f.destination,reference:f.reference}),detail:details.join(" · ").slice(0,600),priority:discrepancy?1:3,stage:"review",target:{type:"trip",id:f.trip_id,tab:"commission"},url:"https://promo.travelfrontiers.pt/admin/crm?tf_action=trip&tf_id="+encodeURIComponent(f.trip_id)+"&tf_tab=commission",days:0,notify:weekly}];
 });
}
export async function operationsCommandText(db:Config,command:"today"|"week"|"payments"|"commissions"){
 const snapshot=await operationsSnapshot(db,command);
 if(command==="commissions"&&snapshot.warnings.length)return "Não foi possível consultar as comissões. Abre o CRM para confirmar os valores.";
 return commandMessage(snapshot.actions,snapshot.today,command)+(snapshot.warnings.length?"\n\n⚠️ Alguns dados complementares não puderam ser consultados.":"");
}
const object=(db:Config,name:string)=>db.url+"/storage/v1/object/"+bucket+"/"+name+".json";
async function errorText(r:Response){const b=await r.json().catch(()=>({}));return String(b.error||"")+" "+String(b.message||"");}
async function claim(db:Config,name:string,payments:string[]=[],preparations:string[]=[]){
 const insert=()=>fetch(object(db,name),{method:"POST",headers:{...db.headers,"x-upsert":"false"},body:JSON.stringify({name,payments,preparations}),cache:"no-store"});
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
async function deliveryRecord(db:Config,name:string):Promise<{payments?:string[];preparations?:string[]}|null>{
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
 const seenPreparation=recent.flatMap(record=>Array.isArray(record?.preparations)?record.preparations:[]);
 const message=makeMessage(includeNewPreparations(includeNewPayments(snapshot.actions,seen),seenPreparation),day,legacy);
 if(!message.count)return {sent:0,actions:0,warnings:snapshot.warnings};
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
 if(!await claim(db,name+"-sent",message.payments,message.preparations)&&!await exists(db,name+"-sent"))throw Error("delivery_marker");
 return {sent:1,actions:message.count,shown:message.shown,warnings:snapshot.warnings};
}

export async function claimCommand(db:Config,id:string){return claim(db,"cmd-"+id);}
export async function releaseCommand(db:Config,id:string){return fetch(object(db,"cmd-"+id),{method:"DELETE",headers:db.headers});}
