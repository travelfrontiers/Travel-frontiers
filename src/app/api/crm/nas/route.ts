import { createHash, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { isAuthorizedStudioUser, supabaseAdminConfig } from "@/lib/crm-api";
import { privateJson, rows } from "@/lib/crm-office-api";
import { nasConfig, nasIdPattern, nasTypes, nasMaxBytes, signNasTicket, verifyNasTicket } from "@/lib/crm-nas-storage";

export const runtime = "nodejs";
const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const probeId="dfdbb4d7-7d58-4d9d-9e90-d5aa206caed6";
const probeData="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u0AAAAASUVORK5CYII=";
const probeBytes=Buffer.from(probeData,"base64");
const probeHash=createHash("sha256").update(probeBytes).digest("hex");
type EntityFolder={scope:"trip"|"client";entity:string;label:string};
function byteLimit(value:string,max:number){let result="";for(const ch of value){if(Buffer.byteLength(result+ch)>max)break;result+=ch;}return result;}
async function entityFolder(db:NonNullable<ReturnType<typeof supabaseAdminConfig>>,tripId:string|null,clientId:string|null):Promise<EntityFolder|null>{
  const entity=tripId||clientId;if(!entity)return null;
  const [record]=await rows<{id:string;reference?:string|null;destination?:string|null;full_name?:string|null}>(db,tripId?"crm_trips":"crm_clients",new URLSearchParams({id:"eq."+entity,select:tripId?"id,reference,destination":"id,full_name"}));
  if(!record)return null;
  return {scope:tripId?"trip":"client",entity:record.id,label:byteLimit(tripId?[record.reference,record.destination].filter(Boolean).join(" - ")||"Viagem":record.full_name||"Cliente",140)};
}
type FileRow = { id: string; trip_id: string|null; client_id: string|null; drive_file_id: string; file_name: string; mime_type: string };
export async function GET(request: NextRequest) {
  if (!await isAuthorizedStudioUser(request)) return privateJson({error:"Acesso não autorizado."},401);
  const nas=nasConfig();return privateJson({configured: Boolean(nas), writeEnabled: process.env.CRM_NAS_WRITE_ENABLED === "true", ...(nas&&{healthUrl:nas.origin+"/health"})});
}
export async function POST(request: NextRequest) {
  if (!await isAuthorizedStudioUser(request)) return privateJson({error:"Acesso não autorizado."},401);
  const nas = nasConfig(), db = supabaseAdminConfig();
  if (!nas || !db) return privateJson({error:"Armazenamento NAS não configurado."},503);
  let body: Record<string,unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 10000) throw Error();
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw Error();
  } catch { return privateJson({error:"Pedido inválido."},400); }
  const lookup = (id: string) => rows<FileRow>(db,"crm_drive_files",new URLSearchParams({drive_file_id:"eq."+id,select:"id,trip_id,client_id,drive_file_id,file_name,mime_type",limit:"1"}));
  try {
    if (body.action === "probe") {
      if(request.headers.get("origin")!=="https://promo.travelfrontiers.pt")return privateJson({error:"Usa o endereço habitual do CRM."},403);
      return privateJson({url:nas.origin+"/v1/files/"+probeId,data:probeData,sha256:probeHash,upload:signNasTicket(nas.key,{op:"upload",id:probeId,type:"image/png",size:probeBytes.length}),read:signNasTicket(nas.key,{op:"read",id:probeId,type:"image/png"})});
    }
    if(body.action==="organize_batch"){
      if(body.after!==undefined&&body.after!==null&&!uuid(body.after))return privateJson({error:"Cursor inválido."},400);
      const query=new URLSearchParams({drive_file_id:"like.nas_*",select:"id,trip_id,client_id,drive_file_id,file_name,mime_type",order:"id.asc",limit:"25"});
      if(body.after)query.set("id","gt."+String(body.after));
      const response=await fetch(db.url+"/rest/v1/crm_drive_files?"+query,{headers:db.headers,cache:"no-store"});
      if(!response.ok)throw Error();
      const files=await response.json() as FileRow[];
      const cache=new Map<string,Promise<EntityFolder|null>>();
      const grants=await Promise.all(files.map(async file=>{
        const match=nasIdPattern.exec(file.drive_file_id);if(!match||!nasTypes.includes(file.mime_type))return null;
        const entity=file.trip_id||file.client_id;if(!entity)return null;
        if(!cache.has(entity))cache.set(entity,entityFolder(db,file.trip_id,file.client_id));
        const meta=await cache.get(entity);if(!meta)return null;
        return {url:nas.origin+"/v1/files/"+match[1],ticket:signNasTicket(nas.key,{op:"organize",id:match[1],type:file.mime_type,...meta,name:byteLimit(file.file_name,190)})};
      }));
      return privateJson({grants:grants.filter(Boolean),skipped:grants.filter(item=>item===null).length,next:files.length===25?files[24].id:null});
    }
    if (body.action === "read") {
      const match = typeof body.fileId === "string" ? nasIdPattern.exec(body.fileId) : null;
      if (!match) return privateJson({error:"Ficheiro inválido."},400);
      const [file] = await lookup(body.fileId as string);
      if (!file || !nasTypes.includes(file.mime_type)) return privateJson({error:"Documento não encontrado."},404);
      return privateJson({url:nas.origin+"/v1/files/"+match[1],ticket:signNasTicket(nas.key,{op:"read",id:match[1],type:file.mime_type}),name:file.file_name,type:file.mime_type});
    }
    if (process.env.CRM_NAS_WRITE_ENABLED !== "true") return privateJson({error:"Escrita no NAS ainda não ativada."},503);
    if (body.action === "upload") {
      const {tripId,clientId,name,type,size,sha256}=body;
      if (Boolean(tripId) === Boolean(clientId) || !uuid(tripId || clientId) || typeof name!=="string" || !name.trim() || name.length>240 || /[\u0000-\u001f]/.test(name) || typeof type!=="string" || !nasTypes.includes(type) || typeof size!=="number" || !Number.isInteger(size) || size<=0 || size>nasMaxBytes || typeof sha256!=="string" || !/^[a-f0-9]{64}$/.test(sha256))
        return privateJson({error:"Ficheiro ou ficha inválidos."},400);
      const meta=await entityFolder(db,tripId as string||null,clientId as string||null);
      if (!meta) return privateJson({error:"Ficha não encontrada."},404);
      const id=randomUUID();
      const ticket=signNasTicket(nas.key,{op:"upload",id,type,size,...meta,name:byteLimit(name.trim(),190)});
      // Separate authorization binds the upload to the chosen CRM entity and filename.
      const association=signNasTicket(nas.key,{op:"associate",id,type,size,sha256,name:name.trim(),tripId:tripId||null,clientId:clientId||null});
      return privateJson({url:nas.origin+"/v1/files/"+id,ticket,association});
    }
    if (body.action === "finalize") {
      const grant=verifyNasTicket(nas.key,body.association,"associate"), receipt=verifyNasTicket(nas.key,body.receipt,"receipt");
      if (!grant || !receipt || grant.id!==receipt.id || grant.type!==receipt.type || grant.size!==receipt.size || grant.sha256!==receipt.sha256 || typeof receipt.sha256!=="string" || !/^[a-f0-9]{64}$/.test(receipt.sha256))
        return privateJson({error:"Não foi possível verificar a gravação no NAS."},400);
      const id="nas_"+grant.id;
      const [existing]=await lookup(id);
      if (existing) {
        if(existing.trip_id!==grant.tripId || existing.client_id!==grant.clientId || existing.file_name!==grant.name || existing.mime_type!==grant.type) return privateJson({error:"Associação incompatível."},409);
        return privateJson({file:existing});
      }
      const response=await fetch(db.url+"/rest/v1/crm_drive_files?select=*",{
        method:"POST",headers:{...db.headers,Prefer:"return=representation"},cache:"no-store",
        body:JSON.stringify({trip_id:grant.tripId,client_id:grant.clientId,drive_file_id:id,file_name:grant.name,mime_type:grant.type})
      });
      if(!response.ok) return privateJson({error:"Ficheiro guardado no NAS; associação pendente."},502);
      const [file]=await response.json() as FileRow[];
      if(!file) throw Error();
      return privateJson({file},201);
    }
    return privateJson({error:"Operação inválida."},400);
  } catch {return privateJson({error:"Não foi possível concluir a operação NAS."},502);}
}
