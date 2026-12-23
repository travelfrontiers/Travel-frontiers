"use client";
import {useState} from "react";
import type {AuthorizedFetch} from "@/lib/crm-office-types";
type Link={id:string;file_name:string;role:string;expires_on:string;revoked_at:string|null};
export default function CrmTravelShareManager({tripId,authorizedFetch}:{tripId:string;authorizedFetch:AuthorizedFetch}){
  const [links,setLinks]=useState<Link[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  async function load(){const result=await authorizedFetch("/api/crm/travel-document-shares?tripId="+encodeURIComponent(tripId));const data=await result.json();if(!result.ok)throw Error(data.error||"Não foi possível consultar as ligações.");setLinks(data.shares);}
  async function run(action:()=>Promise<void>){setBusy(true);setError("");try{await action();}catch(cause){setError(cause instanceof Error?cause.message:"Operação indisponível.");}finally{setBusy(false);}}
  const roles:Record<string,string>={voucher:"Voucher",itinerary:"Roteiro",insurance:"Seguro",other:"Documento"};
  return <details className="mb-3 rounded-xl border border-slate-200 p-3" onToggle={event=>{if(event.currentTarget.open&&!busy)void run(load);}}>
    <summary className="cursor-pointer font-semibold">Gerir ligações de documentos enviados</summary>
    {busy&&<p className="text-sm">A carregar…</p>}{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {links?.length===0&&<p className="text-sm">Sem ligações de documentos nesta viagem.</p>}
    {links&&<ul className="divide-y divide-slate-200 text-sm">{links.map(link=><li key={link.id} className="flex flex-wrap gap-2 py-2"><span className="grow break-all">{roles[link.role]} · {link.file_name} · até {link.expires_on.split("-").reverse().join("/")}{link.revoked_at?" · Revogada":""}</span>{!link.revoked_at&&<button type="button" className="text-red-700 underline" disabled={busy} onClick={()=>{if(window.confirm("Revogar esta ligação? O PDF original fica no NAS."))void run(async()=>{const r=await authorizedFetch("/api/crm/travel-document-shares",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"revoke",tripId,id:link.id})});if(!r.ok)throw Error((await r.json()).error||"Não foi possível revogar.");await load();});}}>Revogar</button>}</li>)}</ul>}
  </details>;
}
