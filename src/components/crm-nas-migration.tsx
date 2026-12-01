"use client";
import {useEffect,useRef,useState} from "react";
import {authorizeDrive,downloadDriveFile,loadGoogle} from "@/lib/crm-drive-client";
import {legacyMigrationInventory,migrateLegacyFile,type LegacyCrmFile} from "@/lib/crm-nas-client";
import type {AuthorizedFetch} from "@/lib/crm-office-types";
const types=["application/pdf","image/jpeg","image/png"];
export default function CrmNasMigration({authorizedFetch}:{authorizedFetch:AuthorizedFetch}){
 const [inventory,setInventory]=useState<LegacyCrmFile[]|null>(null),[clientId,setClientId]=useState(""),[running,setRunning]=useState(false),[message,setMessage]=useState(""),[failures,setFailures]=useState<{name:string;error:string}[]>([]);
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>{let active=true;
   void (async()=>{const r=await authorizedFetch("/api/crm/nas");if(!r.ok)return;const cfg=await r.json();if(!cfg.writeEnabled||!cfg.configured)return;const files=await legacyMigrationInventory(authorizedFetch);if(!active)return;setInventory(files);if(!files.length)return;
     const google=await authorizedFetch("/api/crm/drive?picker=1");if(!google.ok)throw Error("Não foi possível configurar o acesso ao Drive.");
     const g=await google.json();if(!g.clientId)throw Error("A autorização do Drive não está configurada.");await loadGoogle();if(active)setClientId(g.clientId);
   })().catch(e=>{if(active)setMessage(e instanceof Error?e.message:"Não foi possível consultar a migração.");});
   return()=>{active=false;controller.current?.abort();};
 },[authorizedFetch]);
 async function run(){
   if(!inventory?.length||!clientId||controller.current)return;
   const ctrl=new AbortController();controller.current=ctrl;setRunning(true);setFailures([]);setMessage("A autorizar o Google Drive…");
   const errors:{name:string;error:string}[]=[];let completed=0;
   try{
     const token=await authorizeDrive(clientId,ctrl.signal);const remaining=await legacyMigrationInventory(authorizedFetch);
     for(const [index,row] of remaining.entries()){
       if(ctrl.signal.aborted)break;
       setMessage(`A migrar ${index+1}/${remaining.length} · ${row.file_name}`);
       try{
         const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(240000)]);
         const file=await downloadDriveFile(token,row.drive_file_id,types,20*1024*1024,signal);
         await migrateLegacyFile(authorizedFetch,row,file,signal);completed++;
       }catch(e){if(ctrl.signal.aborted)break;errors.push({name:row.file_name,error:e instanceof Error?e.message:"Falha desconhecida."});setFailures([...errors]);}
     }
     setInventory(await legacyMigrationInventory(authorizedFetch));
     setMessage(`${completed} documento(s) migrado(s) e verificado(s). ${errors.length} falha(s).${ctrl.signal.aborted?" Migração interrompida.":""} Os originais do Drive foram mantidos.`);
   }catch(e){setMessage(e instanceof Error?e.message:"Não foi possível migrar.");}
   finally{controller.current=null;setRunning(false);}
 }
 if(!inventory?.length&&!message)return null;
 return <details className="mt-2 rounded-xl border border-slate-300 p-3 text-sm" open={running||undefined}>
   <summary className="cursor-pointer font-semibold">Migrar documentos do Google Drive para o NAS{inventory?.length?" · "+inventory.length+" por migrar":""}</summary>
   <p className="mt-2">Copia e verifica os documentos associados ao CRM, sem eliminar os originais. Mantém o Tailscale ligado e esta página aberta durante a operação.</p>
   <div className="mt-2 flex flex-wrap gap-2">{Boolean(inventory?.length)&&<button type="button" className="rounded-full border px-3 py-2 font-semibold" disabled={running||!clientId} onClick={()=>void run()}>{running?"A migrar…":"Migrar todos os documentos"}</button>}{running&&<button type="button" className="underline" onClick={()=>controller.current?.abort()}>Interromper</button>}</div>
   {message&&<p role="status" className="mt-2">{message}</p>}
   {failures.length>0&&<ul className="mt-2 space-y-1 text-red-700">{failures.map((f,i)=><li key={i}>{f.name}: {f.error}</li>)}</ul>}
   {!running&&inventory?.length===0&&<p className="mt-2">Migração das associações concluída. Atualiza o CRM para ver as novas ligações.</p>}
 </details>;
}
