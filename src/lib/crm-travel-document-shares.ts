import { createHash, randomBytes, randomUUID } from "node:crypto";
import { CrmError, dateOnly, uuid } from "./crm-office-api";
import { emailRest, type EmailConfig } from "./crm-email-context";
import { eligibleTravelSummaryDocuments, type TravelSummaryDocument } from "./crm-travel-summary";
import { readBounded } from "./studio-request";
import QRCode from "qrcode";

export const shareBucket = "crm-travel-document-shares";
export const shareTable = "crm_travel_document_shares";
export const shareOrigin = "https://promo.travelfrontiers.pt";
export const shareFileMax = 20 * 1024 * 1024;
export const shareTotalMax = 60 * 1024 * 1024;
export const shareRoles = ["voucher", "itinerary", "insurance", "other"] as const;
export type ShareRole = typeof shareRoles[number];
export type ShareRow = { id: string; trip_id: string; document_id: string; operation_id: string; storage_id: string; role: ShareRole; file_name: string; byte_size: number; sha256: string; token_hash: string; expires_on: string; created_at: string; verified_at: string | null; revoked_at: string | null; purged_at: string | null };
type Trip = { id: string; return_date: string | null; status: string; archived_at: string | null };
const docColumns = "id,trip_id,drive_file_id,file_name,mime_type,invoice_client_id";
export const shareHash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const shareTokenValid = (token: unknown): token is string => typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
const hexHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
export const shareRoleValid = (role: unknown): role is ShareRole => shareRoles.some(value => value === role);
export const localDay = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export function expiresAfterReturn(day: unknown) {
  if (!dateOnly(day)) throw new CrmError("Define a data de regresso da viagem antes de partilhar documentos.");
  const [year, month, date] = day.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date, last))).toISOString().slice(0, 10);
}
const objectPath = (id: string) => shareBucket + "/" + id + ".pdf";
const storage = (config: EmailConfig) => config.url + "/storage/v1";
const noCache = { cache: "no-store" as const, redirect: "error" as const };
function storageUrl(config: EmailConfig, relative: unknown, path: string) {
  if (typeof relative !== "string" || !relative.startsWith(path + "?")) throw new CrmError("Não foi possível gerar uma ligação segura.", 502);
  const url = new URL(storage(config) + relative);
  if (url.origin !== new URL(config.url).origin || url.pathname !== "/storage/v1" + path || !url.searchParams.get("token")) throw new CrmError("Ligação de armazenamento inválida.", 502);
  return url;
}
async function trip(config: EmailConfig, id: string) {
  const [result] = await emailRest<Trip[]>(config, "crm_trips", { id: "eq." + id, select: "id,return_date,status,archived_at", limit: "1" });
  return result ?? null;
}
async function document(config: EmailConfig, tripId: string, documentId: string) {
  const docs = await emailRest<TravelSummaryDocument[]>(config, "crm_drive_files", { id: "eq." + documentId, trip_id: "eq." + tripId, select: docColumns, limit: "1" });
  return eligibleTravelSummaryDocuments(tripId,docs)[0] ?? null;
}
export async function shareList(config: EmailConfig, tripId: string) {
  // Never send secret hashes, storage paths, or upload tokens to the browser.
  return emailRest<Pick<ShareRow,"id"|"document_id"|"role"|"file_name"|"expires_on"|"created_at"|"revoked_at">[]>(config,shareTable,{
    trip_id:"eq."+tripId,verified_at:"not.is.null", select:"id,document_id,role,file_name,expires_on,created_at,revoked_at", order:"created_at.desc",limit:"100",
  });
}
export async function prepareShare(config: EmailConfig, body: Record<string,unknown>) {
  const {tripId,documentId,operationId,role,size,sha256} = body;
  if (!uuid(tripId)||!uuid(documentId)||!uuid(operationId)||!shareRoleValid(role)||typeof size!=="number"||!Number.isSafeInteger(size)||size<=5||size>shareFileMax||!hexHash(sha256)) throw new CrmError("Documento inválido para partilha.");
  const [current,doc] = await Promise.all([trip(config,tripId),document(config,tripId,documentId)]);
  if (!current || current.archived_at || current.status==="cancelled" || !doc) throw new CrmError("O documento não está disponível nesta viagem.",409);
  const expires = expiresAfterReturn(current.return_date);
  if (expires < localDay()) throw new CrmError("O prazo de partilha já terminou.");
  // Each upload has its own opaque identity. No overwrite of a reviewed PDF is permitted.
  const id = randomUUID(), token = randomBytes(32).toString("base64url");
  const path = "/object/upload/sign/" + objectPath(id);
  const signed = await fetch(storage(config)+path,{...noCache,method:"POST",headers:{...config.headers,"x-upsert":"false"},body:"{}"});
  if(!signed.ok)throw new CrmError("Não foi possível preparar a cópia privada do documento.",502);
  const url = storageUrl(config,(await signed.json()).url,path);
  await emailRest(config,shareTable,{}, {method:"POST",body:JSON.stringify({id,trip_id:tripId,document_id:documentId,operation_id:operationId,storage_id:doc.drive_file_id,role,file_name:doc.file_name,byte_size:size,sha256,token_hash:shareHash(token),expires_on:expires})});
  return {id,token,uploadUrl:url.toString(),expiresOn:expires};
}
export function parseShareManifest(values: readonly FormDataEntryValue[]) {
  if (values.length>10) throw new CrmError("Seleciona até dez documentos.");
  const parsed = values.map(value=>{
    try {
      if(typeof value!=="string"||value.length>240)throw Error();
      const p=JSON.parse(value);
      if(!uuid(p.id)||!shareTokenValid(p.token))throw Error();
      return {id:p.id as string,token:p.token as string};
    } catch {throw new CrmError("Ligação de documento inválida.");}
  });
  if(new Set(parsed.map(p=>p.id)).size!==parsed.length)throw new CrmError("Existem documentos repetidos.");
  return parsed;
}
export async function verifySharesForEmail(config: EmailConfig, tripId:string, operationId:string, form:FormData) {
  const manifest=parseShareManifest(form.getAll("summary_document"));
  if(!manifest.length)return [];
  const current=await trip(config,tripId);
  if(!current||current.archived_at||current.status==="cancelled")throw new CrmError("A viagem já não está disponível.",409);
  const expiry=expiresAfterReturn(current.return_date);
  if(expiry<localDay())throw new CrmError("O prazo de partilha já terminou.");
  const rows=await emailRest<ShareRow[]>(config,shareTable,{id:"in.("+manifest.map(p=>p.id).join(",")+")",trip_id:"eq."+tripId,operation_id:"eq."+operationId,select:"*"});
  if(rows.length!==manifest.length || new Set(rows.map(r=>r.document_id)).size!==rows.length || rows.reduce((sum,r)=>sum+r.byte_size,0)>shareTotalMax)throw new CrmError("Revê os documentos selecionados (máximo 60 MB).");
  const verified = [];
  for(const item of manifest){
    const row=rows.find(r=>r.id===item.id);
    if(!row||row.revoked_at||row.purged_at||row.expires_on!==expiry||row.token_hash!==shareHash(item.token)||!shareRoleValid(row.role)||Date.now()-Date.parse(row.created_at)>2*3600_000)throw new CrmError("Um documento mudou ou expirou. Fecha o rascunho e prepara um novo envio.",409);
    const doc=await document(config,tripId,row.document_id);
    if(!doc||doc.drive_file_id!==row.storage_id||doc.file_name!==row.file_name)throw new CrmError("Um documento já não está disponível. Revê a seleção.",409);
    const file=await fetch(storage(config)+"/object/authenticated/"+objectPath(row.id),{...noCache,headers:config.headers,signal:AbortSignal.timeout(15000)});
    if(!file.ok)throw new CrmError("A cópia privada não está disponível. Tenta novamente.",502);
    const bytes=await readBounded(file.body,shareFileMax);
    if(bytes.length!==row.byte_size||bytes.subarray(0,5).toString("ascii")!=="%PDF-"||shareHash(bytes)!==row.sha256)throw new CrmError("A cópia não coincide com o PDF revisto.",409);
    verified.push({row, url:shareOrigin+"/api/travel-document/"+item.token});
  }
  await emailRest(config,shareTable,{id:"in.("+manifest.map(p=>p.id).join(",")+")",trip_id:"eq."+tripId,operation_id:"eq."+operationId,revoked_at:"is.null"},{method:"PATCH",body:JSON.stringify({verified_at:new Date().toISOString()})});
  return verified;
}
const copy = {
  pt:{heading:"Documentos da viagem",voucher:"Voucher",itinerary:"Roteiro",insurance:"Apólice / seguro",other:"Documento da viagem",open:"Abrir documento",valid:"Disponível até",wa:"Contacta-me pelo WhatsApp"},
  en:{heading:"Travel documents",voucher:"Voucher",itinerary:"Itinerary",insurance:"Insurance policy",other:"Travel document",open:"Open document",valid:"Available until",wa:"Contact me on WhatsApp"},
  fr:{heading:"Documents de voyage",voucher:"Voucher",itinerary:"Itinéraire",insurance:"Assurance",other:"Document de voyage",open:"Ouvrir le document",valid:"Disponible jusqu’au",wa:"Contacte-moi sur WhatsApp"},
} as const;
const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export async function renderTravelShares(shares: Awaited<ReturnType<typeof verifySharesForEmail>>, language:keyof typeof copy) {
  const l=copy[language];
  const cards=[];const text=[];const attachments=[];
  for(const {row,url} of shares){
    const cid="tf-travel-"+row.id+"@travelfrontiers.pt";
    const label=l[row.role], date=new Intl.DateTimeFormat({pt:"pt-PT",en:"en-GB",fr:"fr-FR"}[language],{dateStyle:"medium",timeZone:"UTC"}).format(new Date(row.expires_on+"T00:00:00Z"));
    const qr=await QRCode.toBuffer(url,{type:"png",width:360,margin:4,errorCorrectionLevel:"M"});
    attachments.push({filename:"QR-"+row.role+".png",content:qr,contentType:"image/png",contentDisposition:"inline" as const,cid});
    text.push(label+" — "+l.valid+" "+date+": "+url);
    cards.push('<td style="padding:12px;vertical-align:top;text-align:center;border:1px solid #ddd"><strong>'+escapeHtml(label)+'</strong><br><a href="'+escapeHtml(url)+'"><img src="cid:'+cid+'" width="144" height="144" alt="'+escapeHtml(l.open)+'" style="border:0;display:block;margin:8px auto"></a><a href="'+escapeHtml(url)+'">'+escapeHtml(l.open)+'</a><br><small>'+escapeHtml(l.valid+" "+date)+'</small></td>');
  }
  const rows=[];for(let i=0;i<cards.length;i+=2)rows.push("<tr>"+cards.slice(i,i+2).join("")+"</tr>");
  return {text: text.length?l.heading+"\n"+text.join("\n"):"",
    html: rows.length?'<div style="font-family:Arial,sans-serif;font-size:15px;margin:18px 0"><strong>'+escapeHtml(l.heading)+'</strong><table style="border-collapse:collapse;margin:8px 0">'+rows.join("")+'</table></div>':"",
    contactText:l.wa+": https://wa.me/351918376604",
    contactHtml:'<div style="font-family:Arial,sans-serif;font-size:15px;margin-top:6px"><a href="https://wa.me/351918376604">'+escapeHtml(l.wa)+'</a></div>',attachments};
}
export async function publicShare(config:EmailConfig,token:unknown) {
  if(!shareTokenValid(token))return null;
  const [row]=await emailRest<ShareRow[]>(config,shareTable,{token_hash:"eq."+shareHash(token),select:"*",limit:"1"});
  if(!row||!row.verified_at||row.revoked_at||row.purged_at||row.expires_on<localDay())return null;
  const [current,doc,emails]=await Promise.all([
    trip(config,row.trip_id),document(config,row.trip_id,row.document_id),
    emailRest<{state:string;attachments:{share_id?:string}[]}[]>(config,"crm_emails",{id:"eq."+row.operation_id,trip_id:"eq."+row.trip_id,direction:"eq.out",state:"in.(sending,sent,uncertain)",select:"state,attachments",limit:"1"}),
  ]);
  if(!current||current.status==="cancelled"||!doc||doc.drive_file_id!==row.storage_id||doc.file_name!==row.file_name||!emails[0]?.attachments?.some(a=>a.share_id===row.id))return null;
  // Do not leak the NAS or a durable Storage URL. Only a short-lived download
  // signed by Storage after checking current revocation, source and email state.
  const path="/object/sign/"+objectPath(row.id);
  const signed=await fetch(storage(config)+path,{...noCache,method:"POST",headers:config.headers,body:JSON.stringify({expiresIn:30})});
  if(!signed.ok)return null;
  const url=storageUrl(config,(await signed.json()).signedURL,path);
  url.searchParams.set("download",row.role+".pdf");
  return url.toString();
}
export async function revokeShare(config:EmailConfig,tripId:string,id:string) {
  const updated=await emailRest<ShareRow[]>(config,shareTable,{id:"eq."+id,trip_id:"eq."+tripId,revoked_at:"is.null",select:"id"},{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({revoked_at:new Date().toISOString()})});
  if(!updated.length)throw new CrmError("A ligação já não está ativa.",409);
}

export async function cleanupTravelShares(config:EmailConfig) {
  const now=new Date(), cutoff=new Date(now.getTime()-3*3600_000).toISOString(), abandoned=new Date(now.getTime()-24*3600_000).toISOString();
  const candidates=await emailRest<Pick<ShareRow,"id">[]>(config,shareTable,{purged_at:"is.null",created_at:"lt."+cutoff,
    or:"(expires_on.lt."+localDay(now)+",revoked_at.not.is.null,and(verified_at.is.null,created_at.lt."+abandoned+"))",select:"id",order:"created_at.asc",limit:"50"});
  if(!candidates.length)return 0;
  if(candidates.some(row=>!uuid(row.id)))throw new Error("invalid_share_id");
  const response=await fetch(storage(config)+"/object/"+shareBucket,{...noCache,method:"DELETE",headers:config.headers,body:JSON.stringify({prefixes:candidates.map(row=>row.id+".pdf")}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error("share_cleanup_failed");
  await emailRest(config,shareTable,{id:"in.("+candidates.map(row=>row.id).join(",")+")"},{method:"PATCH",body:JSON.stringify({purged_at:now.toISOString()})});
  return candidates.length;
}
