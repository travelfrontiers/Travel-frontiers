"use client";
import {scheduleCrmRead} from "./crm-read";
import {useCallback,useEffect,useState,type FormEvent} from "react";
import {Copy} from "lucide-react";
import {parseBillingCents,type BillingData} from "@/lib/crm-billing";
import {formatMoney} from "@/lib/crm-finance";
import {officeInput,officeButton,officeSecondary,type AuthorizedFetch} from "@/lib/crm-office-types";

const billingValue = (cents: number | null) => cents === null ? "0" : (cents/100).toFixed(2).replace(".",",");
const mustConfirm = (saved: number | null, draft: string | undefined) =>
  saved === null || parseBillingCents(draft ?? billingValue(saved)) !== saved;

const panel="rounded-2xl border border-slate-200 bg-white p-5";
export default function CrmBilling({authorizedFetch,tripId,active}:{authorizedFetch:AuthorizedFetch;tripId:string;active:boolean}) {
 const [data,setData]=useState<BillingData|null>(null);
 const [draft,setDraft]=useState<Record<string,string>>({});
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const url="/api/crm/finance?billing=1&trip_id="+encodeURIComponent(tripId);
 const apply=useCallback((value:BillingData)=>{
  setData(value);
  setDraft(Object.fromEntries(value.rows.map(r=>[r.id,billingValue(r.invoiced)])));
 },[]);
 const load=useCallback(async(signal?:AbortSignal)=>{
  setLoading(true);setError("");setMessage("");
  try{
   const r=await authorizedFetch(url,{signal});
   const result=await r.json();if(!r.ok)throw new Error(result.error||"Não foi possível carregar a faturação.");
   if(!signal?.aborted)apply(result as BillingData);
  }catch(cause){if(!signal?.aborted){setData(null);setError(cause instanceof Error?cause.message:"Não foi possível carregar a faturação.");}}
  finally{if(!signal?.aborted)setLoading(false);}
 },[apply,authorizedFetch,url]);
 useEffect(()=>{
  if(!active)return;
  const controller=new AbortController();
  const cancel=scheduleCrmRead(()=>load(controller.signal));
  return ()=>{cancel();controller.abort();};
 },[active,load]);
 const changes=data?.rows.filter(r=>mustConfirm(r.invoiced,draft[r.id]))??[];
 async function save(e:FormEvent){
  e.preventDefault();if(!data||loading||saving||!changes.length)return;
  const entries=changes.map(r=>[r.id,parseBillingCents(draft[r.id]??billingValue(r.invoiced))] as const);
  if(entries.some(([,c])=>c===null)){setError("Revê o montante já faturado.");return;}
  setSaving(true);setMessage("");setError("");
  try{
   const r=await authorizedFetch("/api/crm/finance",{method:"POST",headers:{"Content-Type":"application/json"},
     body:JSON.stringify({action:"billing_save",trip_id:tripId,expected_version:data.financeVersion,split_revision:data.splitRevision,revision:data.revision,amounts:Object.fromEntries(entries)})});
   const result=await r.json();if(!r.ok)throw new Error(result.error||"Não foi possível guardar.");
   apply(result as BillingData); setMessage("Valores já faturados confirmados.");
  }catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível guardar.");}
  finally{setSaving(false);}
 }
 async function copy(){
  if(!data?.text||changes.length||saving||loading)return;
  setMessage("");
  try{await navigator.clipboard.writeText(data.text);setMessage("Copiado. Cola no campo Descritivo da GupiTravel.");}
  catch{setMessage("Não consegui copiar automaticamente. Seleciona o texto abaixo e copia-o.");}
 }
 return <section className={panel+" space-y-4"}>
  <header className="flex flex-wrap items-start justify-between gap-3">
   <div><h3 className="text-xl font-bold">Faturação</h3><p className="mt-1 text-sm text-slate-600">Copia num só bloco o que já recebeste e ainda não foi faturado, com uma linha por cliente.</p></div>
   <button type="button" className={officeSecondary} disabled={loading||saving} onClick={()=>void load()}>Atualizar</button>
  </header>
  {loading&&<p role="status" className="text-sm text-slate-600">A carregar pagamentos e faturação…</p>}
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {data&&!loading&&<>
   {data.archived&&<p className="text-sm text-slate-600">Esta viagem está arquivada ou cancelada.</p>}
   {data.unassigned>0&&<p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Há {formatMoney(data.unassigned/100,data.currency)} em movimentos sem cliente identificado. Revê a atribuição em <strong>Pagamentos → Dividir por viajante</strong>. Não divido automaticamente por todos.</p>}
   {!data.rows.length?<p className="text-sm text-slate-600">Não há clientes associados à viagem.</p>:<form onSubmit={save} className="space-y-3">
    <p className="text-sm text-slate-600">Se ainda não houve fatura, deixa <strong>0</strong>. Altera só os valores diferentes e carrega em <strong>Confirmar</strong> uma vez para todos.</p>
    <ul className="space-y-2">{data.rows.map(r=><li key={r.id} className="grid items-start gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[minmax(0,1.3fr)_1fr_1fr_1fr] sm:gap-3">
     <div><p className="font-semibold">{r.name||"Cliente sem nome"}</p>{!r.hasTaxId&&(r.pending??r.paid)>0&&<p className="text-xs text-red-800">Falta o NIF na ficha do cliente.</p>}</div>
     <div><p className="text-xs text-slate-500">Pago, após reembolsos</p><p className="text-sm font-semibold tabular-nums">{formatMoney(r.paid/100,data.currency)}</p></div>
     <label className="block text-xs text-slate-600">Já faturado<span className="sr-only">: {r.name}</span>
      <input className={officeInput+" mt-1"} inputMode="decimal" value={draft[r.id]??billingValue(r.invoiced)} disabled={saving||data.archived}
       onChange={e=>{setDraft(prev=>({...prev,[r.id]:e.target.value}));setMessage("");}}/>
      <span className="mt-1 block text-xs">{mustConfirm(r.invoiced,draft[r.id])?"Por confirmar":"Confirmado"}</span>
     </label>
     <div><p className="text-xs text-slate-500">Por faturar</p><p className="text-sm font-semibold tabular-nums">{r.pending===null?"Por confirmar":formatMoney(r.pending/100,data.currency)}</p>
      {(r.paid<0||(r.invoiced??0)>r.paid)&&<p className="text-xs text-red-800">Revê os pagamentos, reembolsos e faturas deste cliente.</p>}</div>
    </li>)}</ul>
    {!data.archived&&<button type="submit" className={officeSecondary} disabled={saving||!changes.length}>{saving?"A confirmar…":"Confirmar"}</button>}
   </form>}
   {data.text&&!changes.length&&<label className="block text-sm font-medium">Descritivo da GupiTravel
    <textarea readOnly value={data.text} rows={Math.min(10,Math.max(3,data.text.split("\n").length))} className={officeInput+" mt-1"}/>
   </label>}
   <div className="flex flex-wrap items-center gap-3">
    <button type="button" disabled={!data.text||!!changes.length||saving} onClick={()=>void copy()} className={officeButton+" inline-flex items-center gap-2"}><Copy aria-hidden="true" size={16}/>Copiar dados de faturação</button>
    {data.text&&!changes.length&&<p className="text-sm text-slate-600">Total a copiar: <strong>{formatMoney(data.total/100,data.currency)}</strong></p>}
    {!data.text&&!data.archived&&!data.unassigned&&data.rows.every(r=>r.pending===0&&r.paid>=0&&(r.invoiced??0)<=r.paid)&&<p className="text-sm text-slate-600">Não há valores por faturar.</p>}
   </div>
  </>}
  {message&&<p className="text-sm text-orange-800" role="status">{message}</p>}
 </section>;
}
