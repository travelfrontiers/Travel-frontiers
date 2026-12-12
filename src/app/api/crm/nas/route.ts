import { createHash, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { isAuthorizedStudioUser, supabaseAdminConfig } from "@/lib/crm-api";
import { CrmError, failure, privateJson, rows } from "@/lib/crm-office-api";
import { nasConfig, nasIdPattern, nasTypes, nasMaxBytes, signNasTicket, verifyNasTicket } from "@/lib/crm-nas-storage";

import { invoiceLocked, invoiceOwner, invoiceTrip } from "@/lib/crm-invoice";
import { invoiceMaxBytes } from "@/lib/crm-invoice-template";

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
const legacyId=(value:unknown):value is string=>typeof value==="string"&&/^[A-Za-z0-9_-]{10,200}$/.test(value)&&!nasIdPattern.test(value);
// A stable UUID derived from the legacy ID lets old service links resolve without rewriting finance or booking records.
function migratedId(value:string){const bytes=createHash("sha256").update("tf-crm-drive-migration-v1:"+value).digest().subarray(0,16);bytes[6]=(bytes[6]&15)|0x50;bytes[8]=(bytes[8]&63)|0x80;const h=bytes.toString("hex");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20);}
type FileRow = { id: string; trip_id: string|null; client_id: string|null; drive_file_id: string; file_name: string; mime_type: string; invoice_client_id?: string|null };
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
  const lookup = (id: string) => rows<FileRow>(db,"crm_drive_files",new URLSearchParams({drive_file_id:"eq."+id,select:"id,trip_id,client_id,drive_file_id,file_name,mime_type,invoice_client_id",limit:"1"}));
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
    if(body.action==="resolve_legacy"){
      if(!legacyId(body.fileId))return privateJson({error:"Documento inválido."},400);
      const id="nas_"+migratedId(body.fileId);
      const [file]=await lookup(id);
      return privateJson({fileId:file?id:null});
    }
    if(body.action==="migration_list"){
      if(body.after!==null&&body.after!==undefined&&!uuid(body.after))return privateJson({error:"Cursor inválido."},400);
      const query=new URLSearchParams({select:"id,trip_id,client_id,drive_file_id,file_name,mime_type",order:"id.asc",limit:"100"});
      if(body.after)query.set("id","gt."+String(body.after));
      const all=await rows<FileRow>(db,"crm_drive_files",query);
      return privateJson({files:all.filter(f=>!nasIdPattern.test(f.drive_file_id)),next:all.length===100?all[99].id:null});
    }
    if(body.action==="migration_grant"){
      if(process.env.CRM_NAS_WRITE_ENABLED!=="true")return privateJson({error:"Escrita NAS desativada."},503);
      const {rowId,driveId,size,sha256,type}=body;
      if(!uuid(rowId)||!legacyId(driveId)||typeof size!=="number"||!Number.isInteger(size)||size<=0||size>nasMaxBytes||typeof sha256!=="string"||!/^[a-f0-9]{64}$/.test(sha256)||typeof type!=="string"||!nasTypes.includes(type))return privateJson({error:"Documento inválido para migração."},400);
      const [file]=await rows<FileRow>(db,"crm_drive_files",new URLSearchParams({id:"eq."+rowId,select:"id,trip_id,client_id,drive_file_id,file_name,mime_type",limit:"1"}));
      if(!file||file.drive_file_id!==driveId||file.mime_type!==type)return privateJson({error:"O documento foi alterado. Atualiza a migração."},409);
      const meta=await entityFolder(db,file.trip_id,file.client_id);
      if(!meta)return privateJson({error:"Ficha original indisponível."},404);
      const id=migratedId(driveId),name=byteLimit(file.file_name,190);
      return privateJson({url:nas.origin+"/v1/files/"+id,ticket:signNasTicket(nas.key,{op:"upload",id,type,size,...meta,name}),read:signNasTicket(nas.key,{op:"read",id,type}),association:signNasTicket(nas.key,{op:"migrate",id,type,size,sha256,rowId,driveId,tripId:file.trip_id,clientId:file.client_id})});
    }
    if(body.action==="migration_finalize"){
      if(process.env.CRM_NAS_WRITE_ENABLED!=="true")return privateJson({error:"Escrita NAS desativada."},503);
      const grant=verifyNasTicket(nas.key,body.association,"migrate"),receipt=verifyNasTicket(nas.key,body.receipt,"receipt");
      if(!grant||!receipt||!uuid(grant.rowId)||!legacyId(grant.driveId)||grant.id!==migratedId(grant.driveId)||grant.id!==receipt.id||grant.type!==receipt.type||grant.size!==receipt.size||grant.sha256!==receipt.sha256)return privateJson({error:"Não foi possível verificar a cópia."},400);
      const [current]=await rows<FileRow>(db,"crm_drive_files",new URLSearchParams({id:"eq."+grant.rowId,select:"id,trip_id,client_id,drive_file_id,file_name,mime_type",limit:"1"}));
      const id="nas_"+grant.id;
      if(current?.drive_file_id===id)return privateJson({migrated:true});
      if(!current||current.drive_file_id!==grant.driveId||current.trip_id!==grant.tripId||current.client_id!==grant.clientId||current.mime_type!==grant.type)return privateJson({error:"A associação original mudou; foi preservada."},409);
      const query=new URLSearchParams({id:"eq."+current.id,drive_file_id:"eq."+grant.driveId,trip_id:current.trip_id?"eq."+current.trip_id:"is.null",client_id:current.client_id?"eq."+current.client_id:"is.null",mime_type:"eq."+String(grant.type),select:"id"});
      const updated=await fetch(db.url+"/rest/v1/crm_drive_files?"+query,{method:"PATCH",headers:{...db.headers,Prefer:"return=representation"},body:JSON.stringify({drive_file_id:id}),cache:"no-store"});
      if(!updated.ok||!(await updated.json()).length)return privateJson({error:"Cópia guardada; a ligação original foi preservada. Tenta concluir a migração."},409);
      return privateJson({migrated:true});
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
      const {tripId,clientId,name,type,size,sha256,invoiceClientId}=body;
      if (Boolean(tripId) === Boolean(clientId) || !uuid(tripId || clientId) || typeof name!=="string" || !name.trim() || name.length>240 || /[\u0000-\u001f]/.test(name) || typeof type!=="string" || !nasTypes.includes(type) || typeof size!=="number" || !Number.isInteger(size) || size<=0 || size>nasMaxBytes || typeof sha256!=="string" || !/^[a-f0-9]{64}$/.test(sha256))
        return privateJson({error:"Ficheiro ou ficha inválidos."},400);
      if (invoiceClientId !== undefined) {
        if (!uuid(tripId) || clientId || type !== "application/pdf" || size > invoiceMaxBytes) {
          return privateJson({error:"Escolhe uma viagem e uma fatura em PDF até 3,8 MB."},400);
        }
        const trip=await invoiceTrip(db,tripId);
        if(invoiceLocked(trip))throw new CrmError("Esta viagem está arquivada ou cancelada.",409);
        await invoiceOwner(db,trip,invoiceClientId);
        const [duplicate]=await rows<FileRow>(db,"crm_drive_files",new URLSearchParams({
          select:"id",trip_id:"eq."+trip.id,invoice_client_id:"not.is.null",invoice_sha256:"eq."+sha256,limit:"1",
        }));
        if(duplicate)throw new CrmError("Este PDF já está guardado como fatura nesta viagem.",409);
      }
      const meta=await entityFolder(db,tripId as string||null,clientId as string||null);
      if (!meta) return privateJson({error:"Ficha não encontrada."},404);
      const id=randomUUID();
      const ticket=signNasTicket(nas.key,{op:"upload",id,type,size,...meta,name:byteLimit(name.trim(),190)});
      // Separate authorization binds the upload to the chosen CRM entity and filename.
      const association=signNasTicket(nas.key,{op:"associate",id,type,size,sha256,name:name.trim(),tripId:tripId||null,clientId:clientId||null,...(invoiceClientId!==undefined&&{invoiceClientId})});
      return privateJson({url:nas.origin+"/v1/files/"+id,ticket,association});
    }
    if (body.action === "finalize") {
      const grant=verifyNasTicket(nas.key,body.association,"associate"), receipt=verifyNasTicket(nas.key,body.receipt,"receipt");
      if (!grant || !receipt || grant.id!==receipt.id || grant.type!==receipt.type || grant.size!==receipt.size || grant.sha256!==receipt.sha256 || typeof receipt.sha256!=="string" || !/^[a-f0-9]{64}$/.test(receipt.sha256))
        return privateJson({error:"Não foi possível verificar a gravação no NAS."},400);
      const id="nas_"+grant.id;
      const [existing]=await lookup(id);
      if (existing) {
        if(existing.trip_id!==grant.tripId || existing.client_id!==grant.clientId || existing.file_name!==grant.name || existing.mime_type!==grant.type ||
          (grant.invoiceClientId!==undefined && existing.invoice_client_id!==grant.invoiceClientId)) return privateJson({error:"Associação incompatível."},409);
        return privateJson({file:existing});
      }
      if(grant.invoiceClientId!==undefined){
        const trip=await invoiceTrip(db,grant.tripId);
        if(invoiceLocked(trip))throw new CrmError("Esta viagem está arquivada ou cancelada.",409);
        await invoiceOwner(db,trip,grant.invoiceClientId);
      }
      const response=await fetch(db.url+"/rest/v1/crm_drive_files?select=*",{
        method:"POST",headers:{...db.headers,Prefer:"return=representation"},cache:"no-store",
        body:JSON.stringify({trip_id:grant.tripId,client_id:grant.clientId,drive_file_id:id,file_name:grant.name,mime_type:grant.type,...(grant.invoiceClientId!==undefined&&{invoice_client_id:grant.invoiceClientId,invoice_sha256:grant.sha256})})
      });
      if(response.status===409 && grant.invoiceClientId!==undefined) throw new CrmError("Este PDF já está guardado como fatura nesta viagem.",409);
      if(!response.ok) return privateJson({error:"Ficheiro guardado no NAS; associação pendente."},502);
      const [file]=await response.json() as FileRow[];
      if(!file) throw Error();
      return privateJson({file},201);
    }
    return privateJson({error:"Operação inválida."},400);
  } catch (error) {if(error instanceof CrmError)return failure(error);return privateJson({error:"Não foi possível concluir a operação NAS."},502);}
}
