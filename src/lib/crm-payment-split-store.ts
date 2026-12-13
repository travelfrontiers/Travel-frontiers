import { CrmError, type crmConfig } from "./crm-office-api";
import type { SplitSettings } from "./crm-payment-split";
type Config = Awaited<ReturnType<typeof crmConfig>>;
const bucket = "crm-payment-splits";
const objectName = (revision: number) => String(revision).padStart(12,"0") + ".json";
const storage = (config: Config) => config.url + "/storage/v1";

async function storageError(response: Response) {
  const data = await response.json().catch(() => ({}));
  return String(data.error ?? "") + " " + String(data.message ?? "");
}
export async function readSplitRevision(config: Config, trip: string): Promise<SplitSettings|null> {
  const list = await fetch(storage(config) + "/object/list/" + bucket, {method:"POST",headers:config.headers,cache:"no-store",
    body:JSON.stringify({prefix:trip,limit:1,sortBy:{column:"name",order:"desc"}})});
  if (!list.ok) {
    if (/bucket.*not found|NoSuchBucket/i.test(await storageError(list))) return null;
    throw new CrmError("Não foi possível consultar a divisão dos pagamentos.",502);
  }
  const [latest] = await list.json() as {name:string}[];
  if (!latest) return null;
  if (!/^\d{12}\.json$/.test(latest.name)) throw new CrmError("Registo de divisão inválido.",502);
  const result = await fetch(storage(config) + "/object/authenticated/" + bucket + "/" + trip + "/" + latest.name,
    {headers:config.headers,cache:"no-store"});
  if (!result.ok) throw new CrmError("Não foi possível ler a divisão dos pagamentos.",502);
  return await result.json() as SplitSettings;
}
export function splitForCurrency(settings:SplitSettings|null,currency:string):SplitSettings {
  const empty={revision:0,currency,quotas:null,receipts:{}};
  return settings===null?empty:settings.currency===currency?settings:{...empty,revision:settings.revision};
}
export async function readSplit(config: Config, trip: string, currency: string): Promise<SplitSettings> {
  return splitForCurrency(await readSplitRevision(config,trip),currency);
}
export async function writeSplit(config: Config, trip: string, settings: SplitSettings) {
  if (settings.revision === 1) {
    const created = await fetch(storage(config) + "/bucket", {method:"POST",headers:config.headers,
      body:JSON.stringify({id:bucket,name:bucket,public:false,allowed_mime_types:["application/json"]})});
    if (!created.ok && !/already exists|duplicate/i.test(await storageError(created))) throw new CrmError("Não foi possível preparar a divisão.",502);
  }
  // Unique revision names make concurrent edits conflict instead of overwriting each other.
  const result = await fetch(storage(config) + "/object/" + bucket + "/" + trip + "/" + objectName(settings.revision),
    {method:"POST",headers:{...config.headers,"x-upsert":"false"},body:JSON.stringify(settings)});
  if (!result.ok) {
    if (/already exists|duplicate/i.test(await storageError(result))) throw new CrmError("A divisão mudou. Atualiza antes de guardar.",409);
    throw new CrmError("Não foi possível guardar a divisão dos pagamentos.",502);
  }
}

export async function readSplitHistory(config: Config, trip: string, offset: number) {
  const pageSize=10;
  const list=await fetch(storage(config)+"/object/list/"+bucket,{method:"POST",headers:config.headers,cache:"no-store",
    body:JSON.stringify({prefix:trip,limit:pageSize+1,offset,sortBy:{column:"name",order:"desc"}})});
  if(!list.ok){
    if(/bucket.*not found|NoSuchBucket/i.test(await storageError(list)))return {revisions:[],nextOffset:null};
    throw new CrmError("Não foi possível consultar o histórico da divisão.",502);
  }
  const entries=await list.json() as {name:string;created_at?:string|null}[];
  const revisions=await Promise.all(entries.slice(0,pageSize).map(async entry=>{
    if(!/^\d{12}\.json$/.test(entry.name))throw new CrmError("Revisão inválida.",502);
    const response=await fetch(storage(config)+"/object/authenticated/"+bucket+"/"+trip+"/"+entry.name,{headers:config.headers,cache:"no-store"});
    if(!response.ok)throw new CrmError("Não foi possível ler uma revisão.",502);
    const settings=await response.json() as SplitSettings;
    if(settings.revision!==Number(entry.name.slice(0,12)))throw new CrmError("Revisão inconsistente.",502);
    return {revision:settings.revision,currency:settings.currency,quotas:settings.quotas,prices:settings.prices,created_at:entry.created_at??null};
  }));
  return {revisions,nextOffset:entries.length>pageSize?offset+pageSize:null};
}
