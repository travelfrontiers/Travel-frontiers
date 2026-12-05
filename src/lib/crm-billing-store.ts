import { CrmError, uuid, type crmConfig } from "./crm-office-api";
import { maxBillingCents, type BillingState } from "./crm-billing";
type Config = Awaited<ReturnType<typeof crmConfig>>;
const bucket="crm-gupi-billing";
const stateName=(revision:number)=>String(revision).padStart(12,"0")+".json";
const storage=(config:Config)=>config.url+"/storage/v1";
async function errorText(r:Response){
 const body=await r.json().catch(()=>({})); return String(body.error??"")+" "+String(body.message??"");
}
export async function readBilling(config:Config,tripId:string,currency:string):Promise<BillingState> {
 const empty={revision:0,currency,amounts:{}};
 const r=await fetch(storage(config)+"/object/list/"+bucket,{method:"POST",headers:config.headers,cache:"no-store",
  body:JSON.stringify({prefix:tripId,limit:1,sortBy:{column:"name",order:"desc"}})});
 if(!r.ok){
  if(/bucket.*not found|NoSuchBucket/i.test(await errorText(r)))return empty;
  throw new CrmError("Não foi possível consultar os valores já faturados.",502);
 }
 const [item]=await r.json() as {name:string}[];
 if(!item)return empty;
 if(!/^\d{12}\.json$/.test(item.name))throw new CrmError("Registo de faturação inválido.",502);
 const content=await fetch(storage(config)+"/object/authenticated/"+bucket+"/"+tripId+"/"+item.name,
   {headers:config.headers,cache:"no-store"});
 if(!content.ok)throw new CrmError("Não foi possível ler os valores já faturados.",502);
 const state=await content.json() as BillingState;
 if(!state||!Number.isSafeInteger(state.revision)||stateName(state.revision)!==item.name||
    !/^[A-Z]{3}$/.test(state.currency)||!state.amounts||Array.isArray(state.amounts)||typeof state.amounts!=="object"||
    !Object.entries(state.amounts).every(([id,n])=>uuid(id)&&Number.isSafeInteger(n)&&n>=0&&n<=maxBillingCents))
   throw new CrmError("Registo de faturação inválido.",502);
 return state.currency===currency?state:{...empty,revision:state.revision};
}
export async function writeBilling(config:Config,tripId:string,state:BillingState){
 if(state.revision===1){
  const created=await fetch(storage(config)+"/bucket",{method:"POST",headers:config.headers,
    body:JSON.stringify({id:bucket,name:bucket,public:false,allowed_mime_types:["application/json"]})});
  if(!created.ok&&!/already exists|duplicate/i.test(await errorText(created)))throw new CrmError("Não foi possível preparar a faturação.",502);
 }
 const r=await fetch(storage(config)+"/object/"+bucket+"/"+tripId+"/"+stateName(state.revision),
  {method:"POST",headers:{...config.headers,"x-upsert":"false"},body:JSON.stringify(state)});
 if(!r.ok){
  if(r.status===409||/already exists|duplicate/i.test(await errorText(r)))throw new CrmError("A faturação mudou. Atualiza antes de voltar a guardar.",409);
  throw new CrmError("Não foi possível guardar os valores faturados.",502);
 }
}
