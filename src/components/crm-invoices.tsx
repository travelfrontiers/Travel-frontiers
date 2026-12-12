"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import Image from "next/image";
import {downloadNasFile,saveNasFile} from "@/lib/crm-nas-client";
import {invoiceMaxBytes} from "@/lib/crm-invoice-template";
import {officeButton,officeInput,officeSecondary,type AuthorizedFetch} from "@/lib/crm-office-types";

type Client={id:string;full_name:string;email:string|null;message:{subject:string;body:string}};
type Invoice={id:string;drive_file_id:string;file_name:string;clientId:string;latest:{state:string;at:string}|null};
type InvoiceData={locked:boolean;clients:Client[];files:Invoice[]};
const sendLabel:Record<string,string>={sent:"Enviada",sending:"A confirmar no Roundcube",uncertain:"A confirmar no Roundcube",failed:"Envio recusado"};
const reason=(error:unknown,fallback:string)=>error instanceof Error?error.message:fallback;

export default function CrmInvoices({authorizedFetch,tripId,active,onOpenDocuments}:{authorizedFetch:AuthorizedFetch;tripId:string;active:boolean;onOpenDocuments:()=>void}) {
 const [data,setData]=useState<InvoiceData|null>(null);
 const [clientId,setClientId]=useState("");
 const [invoiceId,setInvoiceId]=useState("");
 const [review,setReview]=useState(false);
 const [loading,setLoading]=useState(true);
 const [working,setWorking]=useState("");
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [unconfirmed,setUnconfirmed]=useState<string|null>(null);
 const lock=useRef(false);
 const url="/api/crm/invoices?trip_id="+encodeURIComponent(tripId);
 const load=useCallback(async(signal?:AbortSignal)=>{
  try{
   const r=await authorizedFetch(url,{signal,cache:"no-store"});
   const value=await r.json();if(!r.ok)throw Error(value.error||"Não foi possível carregar as faturas.");
   if(!signal?.aborted)setData(value as InvoiceData);
  }catch(e){if(!signal?.aborted){setData(null);setError(reason(e,"Não foi possível carregar as faturas."));}}
  finally{if(!signal?.aborted)setLoading(false);}
 },[authorizedFetch,url]);
 useEffect(()=>{
  if(!active)return;
  const controller=new AbortController();
  void Promise.resolve().then(() => { if (!controller.signal.aborted) return load(controller.signal); });
  return ()=>controller.abort();
 },[active,load]);
 const client=data?.clients.find(entry=>entry.id===clientId);
 const visible=data?.files.filter(file=>!clientId||file.clientId===clientId)??[];
 const selected=visible.find(file=>file.id===invoiceId);
 const blocked=Boolean(selected?.latest&&selected.latest.state!=="failed")||unconfirmed===selected?.id;
 const canSend=Boolean(client?.email&&selected&&selected.clientId===client.id&&!blocked&&!data?.locked);
 const begin=(action:string)=>{if(lock.current)return false;lock.current=true;setWorking(action);setError("");setNotice("");return true;};
 const end=()=>{lock.current=false;setWorking("");};
 async function open(file:Invoice){
  if(!begin("open"))return;
  try{saveNasFile(await downloadNasFile(authorizedFetch,file.drive_file_id,invoiceMaxBytes));}
  catch(e){setError(reason(e,"Não foi possível abrir a fatura."));}
  finally{end();}
 }
 async function send(){
  if(!review||!canSend||!selected||!client?.email||!begin("send"))return;
  let submitted=false;
  let outcomeKnown=false;
  try{
   const file=await downloadNasFile(authorizedFetch,selected.drive_file_id,invoiceMaxBytes);
   const form=new FormData();
   for(const [key,value] of Object.entries({scope:"trip",id:tripId,template:"invoice",to:client.email,
     invoice_client_id:client.id,invoice_id:selected.id,operation_id:crypto.randomUUID(),...client.message}))form.set(key,value);
   form.set("file_invoice",file);
   submitted=true;
   const response=await authorizedFetch("/api/crm/email",{method:"POST",body:form});
   const result=await response.json();
   if(!response.ok||result.sent!==true){
    outcomeKnown=response.status<500||String(result.error??"").includes("servidor recusou");
    throw Error(result.error||"Não foi possível confirmar o envio.");
   }
   outcomeKnown=true;
   setNotice(result.archived?"Fatura enviada e registada no CRM.":"Fatura enviada e registada no CRM. O Roundcube não confirmou a cópia em Enviados.");
  }catch(e){
   if(submitted&&!outcomeKnown){
    setUnconfirmed(selected.id);
    setError("O CRM não conseguiu confirmar o resultado do envio. Verifica a pasta Enviados no Roundcube antes de repetir.");
   }else setError(reason(e,"Não foi possível enviar a fatura."));
  }finally{if(submitted){setReview(false);await load();}end();}
 }
 if(!active)return null;
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
  <header className="flex flex-wrap items-start justify-between gap-3">
   <div><h3 className="text-xl font-bold">Faturas da viagem</h3><p className="mt-1 text-sm text-slate-600">Escolhe uma fatura guardada em Documentos e envia-a ao cliente.</p></div>
   <div className="flex flex-wrap gap-2"><button type="button" className={officeSecondary} disabled={!!working} onClick={onOpenDocuments}>Abrir documentos</button><button type="button" className={officeSecondary} disabled={loading||!!working} onClick={()=>{setReview(false);setError("");setLoading(true);void load();}}>Atualizar</button></div>
  </header>
  {loading&&<p role="status" className="text-sm text-slate-600">A carregar faturas…</p>}
  {notice&&<p role="status" className="text-sm text-emerald-800">{notice}</p>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {data&&<>
   {data.locked&&<p className="text-sm text-slate-600">Viagem arquivada ou cancelada. Só podes consultar as faturas.</p>}
   <label className="block space-y-1 text-sm font-semibold">Cliente da fatura
    <select value={clientId} className={officeInput} disabled={!!working} onChange={event=>{setClientId(event.target.value);setInvoiceId("");setReview(false);setError("");setNotice("");}}>
     <option value="">Escolher cliente…</option>
     {data.clients.map(c=><option key={c.id} value={c.id}>{c.full_name}{c.email?` · ${c.email}`:" · sem email"}</option>)}
    </select>
   </label>
   {!data.clients.length&&<p className="text-sm text-slate-600">Associa primeiro o cliente à viagem.</p>}
   {client&&!client.email&&<p className="text-sm text-amber-900">Para enviar, preenche o email na ficha do cliente.</p>}
   {visible.length?<ul className="space-y-2">{visible.map(file=><li key={file.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm">
    <div className="min-w-0"><span className="break-all font-semibold">{file.file_name}</span>
     <p className="text-xs text-slate-600">{data.clients.find(c=>c.id===file.clientId)?.full_name??"Cliente já não associado"} · {file.latest?sendLabel[file.latest.state]??"Por confirmar":unconfirmed===file.id?"A confirmar no Roundcube":"Por enviar"}
      {file.latest?.state==="sent"&&` · ${new Intl.DateTimeFormat("pt-PT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Lisbon"}).format(new Date(file.latest.at))}`}
     </p>
    </div>
    <div className="flex flex-wrap gap-2">
     <button type="button" className={officeSecondary} disabled={!!working} onClick={()=>void open(file)}>Descarregar PDF</button>
     {!data.locked&&client&&(!file.latest||file.latest.state==="failed")&&unconfirmed!==file.id&&
      <button type="button" className={officeButton} disabled={!client.email||!!working||loading} onClick={()=>{setInvoiceId(file.id);setReview(true);setError("");setNotice("");}}>Preparar email</button>}
    </div>
   </li>)}</ul>:<p className="text-sm text-slate-600">{client?"Ainda não há faturas para este cliente.":"Ainda não há faturas nesta viagem. Guarda ou marca o PDF em Documentos."}</p>}
   {review&&selected&&client&&<div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-label="Pré-visualização do email de fatura">
    <div className="text-sm"><p><strong>Para:</strong> {client.email}</p><p><strong>Assunto:</strong> {client.message.subject}</p><p><strong>Anexo:</strong> {selected.file_name}</p></div>
    <div className="rounded-lg bg-white p-3 text-sm"><p className="whitespace-pre-wrap">{client.message.body}</p>
     <Image className="mt-3 h-auto w-full max-w-[500px]" src="/email-signature-inline.jpg" alt="Tiago Ferreira · Travel Frontiers · GupiTravel" width={1050} height={351} unoptimized/>
    </div>
    <div className="flex flex-wrap gap-2"><button type="button" className={officeButton} disabled={!canSend||!!working||loading} onClick={()=>void send()}>{working==="send"?"A enviar…":"Confirmar e enviar"}</button>
     <button type="button" className={officeSecondary} disabled={!!working} onClick={()=>setReview(false)}>Cancelar</button></div>
   </div>}
  </>}
 </section>;
}
