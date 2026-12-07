"use client";
import {useEffect,useState} from "react";
import {officeInput,officeSecondary,type AuthorizedFetch} from "@/lib/crm-office-types";
import {addDays} from "@/lib/crm-calendar";
type Data={pilot:null|{expires_at:string;submitted_at:string|null;service_score:number|null;trip_score:number|null;liked:string|null;improvement:string|null;contact_requested:boolean};automatic:boolean;trip:{status:string;archived_at:string|null;return_date:string|null};state:null|{
 paused:boolean;pause_reason:string|null;resumed_on:string|null;invited_at:string|null;reminded_at:string|null;dispatch:string|null;claimed_at:string|null;
 submitted_at:string|null;service_score:number|null;trip_score:number|null;liked:string|null;improvement:string|null;contact_requested:boolean
}};
const button=officeSecondary+" min-h-11";
const profile="https://www.trustpilot.com/review/travelfrontiers.pt";
const date=(v:string)=>new Intl.DateTimeFormat("pt-PT",{dateStyle:"medium",timeZone:"Europe/Lisbon"}).format(new Date(v.length===10?v+"T12:00:00Z":v));
const time=(v:string)=>new Intl.DateTimeFormat("pt-PT",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Lisbon"}).format(new Date(v));
export default function CrmPostTrip({tripId,authorizedFetch}:{tripId:string;authorizedFetch:AuthorizedFetch}){
 const [data,setData]=useState<Data|null>(null),[reason,setReason]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState(""),[saving,setSaving]=useState(false),[reload,setReload]=useState(0);
 useEffect(()=>{
  let current=true;const c=new AbortController();
  void (async()=>{try{
   const r=await authorizedFetch("/api/crm/post-trip?trip_id="+tripId,{signal:c.signal});
   const result=await r.json();if(!r.ok)throw Error(result.error||"Não foi possível consultar o pós-viagem.");
   if(current){setData(result);setReason(result.state?.pause_reason??"");setError("");}
  }catch(e){if(current)setError(e instanceof Error?e.message:"Não foi possível consultar o pós-viagem.");}})();
  return ()=>{current=false;c.abort();};
 },[tripId,authorizedFetch,reload]);
 async function change(paused:boolean){
  if(!paused&&!window.confirm("Retomar o pós-viagem? Se a viagem for elegível, o envio pode voltar a avançar na próxima execução."))return;
  setSaving(true);setError("");setNotice("");
  try{
   const r=await authorizedFetch("/api/crm/post-trip",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({trip_id:tripId,paused,reason})});
   const result=await r.json();if(!r.ok)throw Error(result.error||"Não foi possível guardar a alteração.");
   setData(result);setReason(result.state?.pause_reason??"");setNotice(paused?"Pós-viagem em pausa.":"Pós-viagem retomado.");
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível guardar a alteração.");}finally{setSaving(false);}
 }
 const s=data?.state, t=data?.trip, disabled=t?.archived_at||t?.status==="cancelled";
 const dateDue=t?.return_date?addDays(t.return_date,2):null;
 const due=dateDue&&s?.resumed_on&&s.resumed_on>dateDue?s.resumed_on:dateDue;
 return <section className="space-y-4 rounded-2xl border border-slate-200 p-4 sm:p-5">
  <header className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">Pós-viagem</h3><p className="text-sm">Avaliação pública e feedback privado, num único email.</p></div><a href={profile} target="_blank" rel="noreferrer" className="text-sm underline">Perfil no Trustpilot ↗</a></header>
  {error&&<div role="alert" className="text-sm text-red-700">{error} <button type="button" className="underline" onClick={()=>setReload(n=>n+1)}>Atualizar</button></div>}
  {notice&&<p role="status" className="text-sm font-semibold">{notice}</p>}
  {!data&&!error&&<p role="status" className="text-sm">A carregar…</p>}
  {data&&<>
   <div className="space-y-1 rounded-xl border border-slate-200 p-3 text-sm">
    <strong>{disabled?"Sem envio: viagem cancelada ou arquivada":s?.paused?"Em pausa":s?.submitted_at?"Resposta recebida":s?.dispatch?"Envio a confirmar":s?.reminded_at?"Lembrete enviado":s?.invited_at?"Convite enviado":!data.automatic?"Envio automático desligado":due?"A aguardar envio":"Sem data de regresso"}</strong>
    {!data.automatic&&s?.paused&&<p>O envio automático está desligado globalmente.</p>}
    {due&&!s?.invited_at&&!disabled&&<p>Elegível a partir de {date(due)}, se o fluxo estiver ativo e o contacto principal tiver email.</p>}
    {s?.invited_at&&<p>Convite enviado: {time(s.invited_at)}.</p>}
    {s?.reminded_at&&<p>Lembrete enviado: {time(s.reminded_at)}.</p>}
    {s?.dispatch&&s.claimed_at&&<p>Tentativa em {time(s.claimed_at)}. Se continuar por confirmar, verifica os enviados antes de repetir.</p>}
   </div>
   {!disabled&&!s?.submitted_at&&!s?.reminded_at&&<div className="space-y-2">
    {s?.paused?<>{s.pause_reason&&<p className="text-sm">Motivo interno: {s.pause_reason}</p>}<button type="button" className={button} disabled={saving} onClick={()=>void change(false)}>Retomar pós-viagem</button></>:
    <><label className="block text-sm">Motivo interno da pausa (opcional)<input className={officeInput} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
    <button type="button" className={button} disabled={saving} onClick={()=>void change(true)}>Pausar pós-viagem</button></>}
    <p className="text-xs">A pausa trava o convite e o lembrete ainda não enviados. Não retira um email já enviado.</p>
   </div>}
   {data.pilot&&<div className="space-y-2 rounded-xl border border-orange-200 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Teste interno</h4><button type="button" className={button} onClick={()=>setReload(n=>n+1)}>Atualizar resposta de teste</button></div>
    {!data.pilot.submitted_at?<p>{Date.parse(data.pilot.expires_at)>Date.now()?"À espera da resposta de teste.":"A ligação de teste expirou."}</p>:<>
      <p>Recebido: {time(data.pilot.submitted_at)} · Acompanhamento: <strong>{data.pilot.service_score}/5</strong> · Viagem: <strong>{data.pilot.trip_score}/5</strong></p>
      {data.pilot.liked&&<div><strong>O que correu melhor</strong><p className="whitespace-pre-wrap">{data.pilot.liked}</p></div>}
      {data.pilot.improvement&&<div><strong>O que mudaria</strong><p className="whitespace-pre-wrap">{data.pilot.improvement}</p></div>}
      {data.pilot.contact_requested&&<p>No teste, foi assinalado um pedido de contacto.</p>}
    </>}
    <p className="text-xs">Não conta como avaliação real e não cria tarefas nem alertas.</p>
   </div>}
   {s?.submitted_at&&<div className="space-y-2 text-sm"><h4 className="font-semibold">Feedback privado · {time(s.submitted_at)}</h4><p>Acompanhamento: <strong>{s.service_score}/5</strong> · Viagem: <strong>{s.trip_score}/5</strong></p>
    {s.liked&&<div><strong>O que correu melhor</strong><p className="whitespace-pre-wrap">{s.liked}</p></div>}
    {s.improvement&&<div><strong>O que mudaria</strong><p className="whitespace-pre-wrap">{s.improvement}</p></div>}
    {s.contact_requested&&<p className="font-semibold">O cliente pediu contacto.</p>}</div>}
  </>}
 </section>;
}
