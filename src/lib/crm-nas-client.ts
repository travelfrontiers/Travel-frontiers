import type { AuthorizedFetch } from "./crm-office-types";
export const isNasFile = (id: string) => /^nas_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
export type CrmStoredFile = {id:string;drive_file_id:string;file_name:string;mime_type:string};
export type NasPending = {association:string;receipt:string};
async function request(fetchCrm:AuthorizedFetch,body:unknown) {
  const response=await fetchCrm("/api/crm/nas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||"Não foi possível aceder ao NAS.");
  return data;
}
async function transfer(url:string,ticket:string,init:RequestInit={}) {
  try {
    const target=new URL(url);
    if(target.protocol!=="https:"||!target.hostname.endsWith(".ts.net")||!target.pathname.startsWith("/v1/files/"))throw Error();
    return await fetch(target,{...init,headers:{...init.headers,Authorization:"Bearer "+ticket},cache:"no-store",credentials:"omit",redirect:"error",signal:init.signal||AbortSignal.timeout(120000)});
  } catch {throw Error("NAS inacessível. Confirma que o Tailscale está ligado e permite o acesso à rede local no navegador.");}
}
async function digest(bytes:ArrayBuffer){const hash=await crypto.subtle.digest("SHA-256",bytes);return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");}
export async function testNasConnection(fetchCrm:AuthorizedFetch){
  const grant=await request(fetchCrm,{action:"probe"});
  if((await transfer(grant.url,"invalid.ticket")).status!==401)throw Error("O NAS não rejeitou o acesso sem autorização.");
  let response=await transfer(grant.url,grant.read);
  if(response.status===404){
    const bytes=Uint8Array.from(atob(grant.data),c=>c.charCodeAt(0));
    const saved=await transfer(grant.url,grant.upload,{method:"PUT",headers:{"Content-Type":"image/png"},body:new Blob([bytes],{type:"image/png"})});
    if(!saved.ok&&saved.status!==409)throw Error("Falha na escrita de teste ("+saved.status+").");
    response=await transfer(grant.url,grant.read);
  }
  if(!response.ok)throw Error("Falha na leitura de teste ("+response.status+").");
  if(await digest(await response.arrayBuffer())!==grant.sha256)throw Error("Falha na verificação de integridade.");
  return "NAS: ligação, escrita, leitura e integridade verificadas.";
}
// Organize previously saved NAS files once per CRM page session; no Google authorization required.
export async function organizeExistingNasFiles(fetchCrm:AuthorizedFetch,signal:AbortSignal){
  const config=await fetchCrm("/api/crm/nas",{signal});if(!config.ok)return;
  const data=await config.json();if(!data.configured||!data.healthUrl)return;
  const marker='tf-crm-nas-layout-2:'+data.healthUrl;
  try{const last=Number(localStorage.getItem(marker)||0);if(Date.now()-last<86400000)return;}catch{/* Storage may be disabled. */}
  let health:Response;try{health=await fetch(data.healthUrl,{credentials:"omit",cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])});}catch{return;}
  if(!health.ok||(await health.json()).layout!==2)return;
  let next:string|null=null,failed=0;
  do{if(signal.aborted)return;const batch=await request(fetchCrm,{action:"organize_batch",after:next});failed+=Number(batch.skipped||0);for(const grant of batch.grants){if(signal.aborted)return;try{const response=await transfer(grant.url,grant.ticket,{method:"POST",signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});if(!response.ok)failed++;}catch{failed++;}}next=batch.next;}while(next);
  if(failed&&!signal.aborted)throw Error(failed+" documento(s) NAS não puderam ser organizados. Os originais não foram alterados.");
  if(!signal.aborted)try{localStorage.setItem(marker,String(Date.now()));}catch{/* Safe to repeat. */}
}
export async function uploadNasFile(fetchCrm:AuthorizedFetch,file:File,entity:{tripId?:string;clientId?:string}):Promise<NasPending>{
  const sha256=await digest(await file.arrayBuffer());
  const grant=await request(fetchCrm,{action:"upload",...entity,name:file.name,type:file.type,size:file.size,sha256});
  const response=await transfer(grant.url,grant.ticket,{method:"PUT",headers:{"Content-Type":file.type},body:file});
  if(!response.ok)throw Error("Não foi possível guardar o ficheiro no NAS ("+response.status+").");
  const result=await response.json();
  if(typeof result.receipt!=="string" || result.sha256!==sha256)throw Error("O NAS não confirmou a gravação.");
  return {association:grant.association,receipt:result.receipt};
}
export async function finalizeNasFile(fetchCrm:AuthorizedFetch,pending:NasPending):Promise<CrmStoredFile>{
  return (await request(fetchCrm,{action:"finalize",...pending})).file;
}
export async function downloadNasFile(fetchCrm:AuthorizedFetch,id:string,max=20*1024*1024,signal?:AbortSignal):Promise<File>{
  if(!isNasFile(id))throw Error("Documento NAS inválido.");
  const grant=await request(fetchCrm,{action:"read",fileId:id});
  const response=await transfer(grant.url,grant.ticket,{signal});
  if(!response.ok)throw Error("Não foi possível ler o documento no NAS ("+response.status+").");
  const length=Number(response.headers.get("content-length"));
  if(length>max)throw Error("O documento excede o tamanho permitido.");
  const blob=await response.blob();
  if(!blob.size||blob.size>max)throw Error("O documento está vazio ou excede o tamanho permitido.");
  return new File([blob],grant.name,{type:grant.type});
}
export function saveNasFile(file:File){
  const url=URL.createObjectURL(file);
  const a=document.createElement("a");
  a.href=url;a.download=file.name;a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export const storedDocumentUrl=(id:string)=>isNasFile(id)
  ? "https://promo.travelfrontiers.pt/admin/crm?document="+encodeURIComponent(id)
  : "https://drive.google.com/file/d/"+encodeURIComponent(id)+"/view";
export function nasIdFromUrl(value:string|undefined){
  if(!value)return null;
  try{const u=new URL(value);const id=u.searchParams.get("document");
    return u.origin==="https://promo.travelfrontiers.pt"&&u.pathname==="/admin/crm"&&id&&isNasFile(id)?id:null;
  }catch{return null;}
}
