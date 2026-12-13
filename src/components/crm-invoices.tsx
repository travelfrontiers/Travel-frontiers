"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import Image from "next/image";
import {downloadNasFile,saveNasFile} from "@/lib/crm-nas-client";
import {invoiceMaxBytes} from "@/lib/crm-invoice-template";
import {sendInvoiceBatch,unsentInvoiceFiles,type InvoiceDelivery,type InvoiceOutcome} from "@/lib/crm-invoice-delivery";
import {officeButton,officeInput,officeSecondary,type AuthorizedFetch} from "@/lib/crm-office-types";

type Client={id:string;full_name:string;email:string|null;message:{subject:string;body:string}};
type Invoice={id:string;drive_file_id:string;file_name:string;clientId:string;latest:{state:string;at:string}|null};
type InvoiceData={locked:boolean;clients:Client[];files:Invoice[]};
const sendLabel:Record<string,string>={sent:"Enviada",sending:"A confirmar no Roundcube",uncertain:"A confirmar no Roundcube",failed:"Envio recusado"};
const reason=(error:unknown,fallback:string)=>error instanceof Error?error.message:fallback;
const sendDate=new Intl.DateTimeFormat("pt-PT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Lisbon"});

export default function CrmInvoices({authorizedFetch,tripId,active,onOpenDocuments,revision=0}:{revision?:number;authorizedFetch:AuthorizedFetch;tripId:string;active:boolean;onOpenDocuments:()=>void}) {
 const [data,setData]=useState<InvoiceData|null>(null);
 const [clientId,setClientId]=useState("");
 const [selected,setSelected]=useState<Set<string>>(new Set());
 const [review,setReview]=useState<InvoiceDelivery[]>([]);
 const [loading,setLoading]=useState(true);
 const [working,setWorking]=useState("");
 const [progress,setProgress]=useState({done:0,total:0});
 const [outcomes,setOutcomes]=useState<InvoiceOutcome[]>([]);
 const [error,setError]=useState("");
 const [protectedStatuses,setProtectedStatuses]=useState<Map<string,"sent"|"uncertain">>(new Map());
 const lock=useRef(false);
 const reviewPanel=useRef<HTMLDivElement>(null);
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
  void Promise.resolve().then(()=>{if(!controller.signal.aborted)return load(controller.signal);});
  return ()=>controller.abort();
 },[active,load,revision]);
 useEffect(()=>{if(active&&review.length)reviewPanel.current?.focus();},[active,review]);

 const clients=new Map(data?.clients.map(entry=>[entry.id,entry]));
 const client=clients.get(clientId);
 const visible=data?.files.filter(file=>!clientId||file.clientId===clientId)??[];
 const canSelect=(file:Invoice)=>!data?.locked&&Boolean(clients.get(file.clientId)?.email)
   &&(!file.latest||file.latest.state==="failed")&&!protectedStatuses.has(file.id);
 const chosen=data?.files.filter(file=>selected.has(file.id)&&canSelect(file))??[];
 const unsent=unsentInvoiceFiles(data?.files??[],canSelect);
 const validReview=Boolean(data&&review.length&&review.every(entry=>{
   const file=data.files.find(file=>file.id===entry.invoiceId);
   const owner=file&&clients.get(file.clientId);
   return file&&canSelect(file)&&file.drive_file_id===entry.storageId&&owner?.id===entry.clientId&&owner.email===entry.recipient
     &&owner.message.subject===entry.message.subject&&owner.message.body===entry.message.body;
 }));
 const begin=(action:string)=>{if(lock.current)return false;lock.current=true;setWorking(action);setError("");return true;};
 const end=()=>{lock.current=false;setWorking("");};
 function toggle(id:string,checked:boolean){
  setReview([]);
  setSelected(previous=>{const next=new Set(previous);if(checked)next.add(id);else next.delete(id);return next;});
 }
 function prepare(files:Invoice[]){
  const entries:InvoiceDelivery[]=files.flatMap(file=>{
   const owner=clients.get(file.clientId);
   return owner?.email&&canSelect(file)?[{invoiceId:file.id,storageId:file.drive_file_id,filename:file.file_name,
     clientId:owner.id,clientName:owner.full_name,recipient:owner.email,message:{...owner.message}}]:[];
  });
  setError("");setOutcomes([]);setReview(entries);
 }
 async function open(file:Invoice){
  if(!begin("open"))return;
  try{saveNasFile(await downloadNasFile(authorizedFetch,file.drive_file_id,invoiceMaxBytes));}
  catch(e){setError(reason(e,"Não foi possível abrir a fatura."));}
  finally{end();}
 }
 async function send(){
  if(!validReview||!begin("send"))return;
  setOutcomes([]);
  try{
   const result=await sendInvoiceBatch(authorizedFetch,tripId,review,(done,total)=>setProgress({done,total}));
   const protect=new Map<string,"sent"|"uncertain">();
   for(const row of result)if(row.state!=="failed")protect.set(row.invoice.invoiceId,row.state);
   setProtectedStatuses(previous=>new Map([...previous,...protect]));
   setSelected(previous=>new Set([...previous].filter(id=>!protect.has(id))));
   setReview([]);setOutcomes(result);
   await load();
  }finally{end();}
 }
 if(!active)return null;
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
  <header className="flex flex-wrap items-start justify-between gap-3">
   <div><h3 className="text-xl font-bold">Faturas da viagem</h3><p className="mt-1 text-sm text-slate-600">Seleciona as faturas a enviar. Cada email inclui apenas o PDF do respetivo cliente.</p></div>
   <div className="flex flex-wrap gap-2">
    <button type="button" className={officeButton} disabled={loading||!!working||!unsent.length} onClick={()=>prepare(unsent)}
      title="Inclui as faturas por enviar de toda a viagem com email registado">Enviar a todos{unsent.length>0&&` (${unsent.length})`}</button>
    <button type="button" className={officeSecondary} disabled={!!working} onClick={onOpenDocuments}>Abrir documentos</button><button type="button" className={officeSecondary} disabled={loading||!!working} onClick={()=>{setReview([]);setError("");setLoading(true);void load();}}>Atualizar</button></div>
  </header>
  {clientId&&unsent.length>0&&<p className="text-xs text-slate-600">«Enviar a todos» inclui as faturas por enviar de toda a viagem, mesmo com filtro ativo.</p>}
  {loading&&<p role="status" className="text-sm text-slate-600">A carregar faturas…</p>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {outcomes.length>0&&<div role="status" className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
   <p className="font-semibold">Resultado do envio</p>
   <ul className="space-y-1">{outcomes.map(row=><li key={row.invoice.invoiceId}>
    <strong>{row.invoice.clientName}</strong> · {row.invoice.filename}: {row.state==="sent" ? (row.archived?"Enviada.":"Enviada. Sem confirmação da cópia no Roundcube.") :
     row.state==="uncertain"?`Por confirmar. ${row.detail}`:`Não enviada. ${row.detail}`}
   </li>)}</ul>
  </div>}
  {data&&<>
   {data.locked&&<p className="text-sm text-slate-600">Viagem arquivada ou cancelada. Só podes consultar as faturas.</p>}
   <label className="block space-y-1 text-sm font-semibold">Filtrar por cliente
    <select value={clientId} className={officeInput} disabled={!!working} onChange={event=>{setClientId(event.target.value);setReview([]);setError("");}}>
     <option value="">Todos os clientes</option>
     {data.clients.map(c=><option key={c.id} value={c.id}>{c.full_name}{c.email?` · ${c.email}`:" · sem email"}</option>)}
    </select>
   </label>
   {!data.clients.length&&<p className="text-sm text-slate-600">Associa primeiro o cliente à viagem.</p>}
   {chosen.length>0&&<div className="flex flex-wrap items-center gap-2 rounded-lg bg-orange-50 p-2 text-sm">
    <button type="button" className={officeButton} disabled={!!working||loading} onClick={()=>prepare(chosen)}>Preparar envio ({chosen.length})</button>
    <button type="button" className={officeSecondary} disabled={!!working} onClick={()=>{setSelected(new Set());setReview([]);}}>Limpar seleção</button>
   </div>}
   {visible.length?<ul className="space-y-2">{visible.map(file=>{
    const owner=clients.get(file.clientId), eligible=canSelect(file);
    const recent=protectedStatuses.get(file.id);
    const status=file.latest?.state==="sent"?"Enviada":recent?sendLabel[recent]:file.latest?sendLabel[file.latest.state]??"Por confirmar":"Por enviar";
    return <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm">
     <div className="flex min-w-0 items-center gap-3">
      {eligible&&<input type="checkbox" className="size-4 shrink-0 accent-orange-800" aria-label={`Selecionar ${file.file_name} de ${owner?.full_name}`}
        checked={selected.has(file.id)} disabled={!!working||loading} onChange={event=>toggle(file.id,event.target.checked)}/>}
      <div className="min-w-0"><span className="break-all font-semibold">{file.file_name}</span>
       <p className="text-xs text-slate-600">{owner?.full_name??"Cliente já não associado"} · {status}
        {owner&&!owner.email&&" · Sem email na ficha do cliente"}
        {file.latest?.state==="sent"&&` · ${sendDate.format(new Date(file.latest.at))}`}
       </p>
      </div>
     </div>
     <div className="flex flex-wrap gap-2">
      <button type="button" className={officeSecondary} disabled={!!working} onClick={()=>void open(file)}>Descarregar PDF</button>
      {eligible&&<button type="button" className={officeSecondary} disabled={!!working||loading} onClick={()=>prepare([file])}>Preparar email</button>}
     </div>
    </li>;
   })}</ul>:<p className="text-sm text-slate-600">{client?"Ainda não há faturas para este cliente.":"Ainda não há faturas nesta viagem. Guarda ou marca o PDF em Documentos."}</p>}
   {review.length>0&&<div ref={reviewPanel} tabIndex={-1} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-label="Rever envio de faturas">
    <h4 className="font-semibold">{review.length===1?"Rever email":"Rever "+review.length+" emails separados"}</h4>
    <ul className="space-y-2">{review.map(entry=><li key={entry.invoiceId} className="break-words rounded-lg bg-white p-3 text-sm">
     <p><strong>Para:</strong> {entry.clientName} ({entry.recipient})</p><p><strong>Assunto:</strong> {entry.message.subject}</p><p><strong>Anexo:</strong> {entry.filename}</p>
     {review.length===1?<p className="mt-2 whitespace-pre-wrap border-t border-slate-200 pt-2">{entry.message.body}</p>:<details className="mt-2"><summary className="cursor-pointer font-semibold">Ver texto</summary><p className="mt-2 whitespace-pre-wrap">{entry.message.body}</p></details>}
    </li>)}</ul>
    <div><p className="text-xs text-slate-600">Assinatura incluída em cada email</p>
     <Image className="mt-1 h-auto w-full max-w-[500px]" src="/email-signature-inline.jpg" alt="Tiago Ferreira · Travel Frontiers · GupiTravel" width={1050} height={351} unoptimized/>
    </div>
    {!validReview&&<p className="text-sm text-amber-900">Algum dado mudou. Volta a preparar o envio antes de confirmar.</p>}
    {working==="send"&&<p role="status" className="text-sm">Processados {progress.done} de {progress.total}. Mantém esta página aberta.</p>}
    <div className="flex flex-wrap gap-2"><button type="button" className={officeButton} disabled={!validReview||!!working||loading} onClick={()=>void send()}>{working==="send"?"A enviar…":review.length===1?"Confirmar e enviar":`Confirmar e enviar ${review.length} emails`}</button>
     <button type="button" className={officeSecondary} disabled={!!working} onClick={()=>setReview([])}>Cancelar</button></div>
   </div>}
  </>}
 </section>;
}
