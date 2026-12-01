import {useEffect, useState, type FormEvent} from "react";
import {formatFinanceDate, formatMoney, receiptKinds, type FinanceDetail, type Receipt} from "@/lib/crm-finance";
import {attributed, customerReceipt, equalShares, payableCents, travelers, validQuotas, validShares, type Shares, type SplitView} from "@/lib/crm-payment-split";
import {officeInput, officeSecondary, type AuthorizedFetch} from "@/lib/crm-office-types";

type Loaded = SplitView & {detail:FinanceDetail};
type Edit = {receipt:Receipt|null; target:number; fields:Record<string,string>};
type HistoryRevision={revision:number;currency:string;quotas:Shares|null;created_at:string|null};
type HistoryPage={revisions:HistoryRevision[];nextOffset:number|null;names:Record<string,string>};
const asFields = (shares:Shares) => Object.fromEntries(Object.entries(shares).map(([id,cents])=>[id,(cents/100).toFixed(2)]));

type ScheduleRemainder = {balance:number; earliest?:string; save:(date:string)=>Promise<void>};
export function PaymentSplit({detail:parent,authorizedFetch,onPay,scheduleRemainder,nextPayment,busy:financeBusy}:{
  detail:FinanceDetail;authorizedFetch:AuthorizedFetch;onPay:(id:string)=>void;
  scheduleRemainder?:ScheduleRemainder;nextPayment?:{due_on:string;amount_remaining:number};busy:boolean;
}) {
  const [open,setOpen]=useState(false);
  const [deadline,setDeadline]=useState("");
  const [scheduleError,setScheduleError]=useState("");
  const [loaded,setLoaded]=useState<Loaded|null>(null);
  const [edit,setEdit]=useState<Edit|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0);
  const [history,setHistory]=useState<HistoryPage|null>(null);
  const [historyBusy,setHistoryBusy]=useState(false);
  const [historyError,setHistoryError]=useState("");
  useEffect(()=>{setHistory(null);setHistoryError("");},[parent.summary.trip_id]);
  useEffect(()=>{
    const controller=new AbortController();
    setError("");setEdit(null);
    async function read() {
      const response=await authorizedFetch("/api/crm/finance?split=1&trip_id="+encodeURIComponent(parent.summary.trip_id),{signal:controller.signal});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error || "Não foi possível carregar a divisão.");
      if(!controller.signal.aborted) setLoaded(data);
    }
    read().catch(cause=>{if(!controller.signal.aborted)setError(cause.message);});
    return ()=>controller.abort();
  },[parent,authorizedFetch,attempt]);

  const feedback=error && <p role="alert" className="text-sm text-red-700">{error} <button className="underline" type="button" disabled={busy} onClick={()=>setAttempt(n=>n+1)}>Atualizar divisão</button></p>;
  if(!loaded) return <div className="mt-3">{feedback || (open && <p role="status">A carregar divisão…</p>)}</div>;
  const {detail,settings,names}=loaded;
  const ids=travelers(detail), total=payableCents(detail);
  if (!ids.length || total===null) return open ? <p className="mt-3 text-sm">{!ids.length ? "Adiciona os viajantes à reserva para dividir os pagamentos." : "Define o total da reserva para dividir os pagamentos."}</p> : null;
  const money=(cents:number)=>formatMoney(cents/100,detail.summary.currency);
  const name=(id:string)=>names[id] || (id.startsWith("guest-") ? "Viajante sem ficha "+id.slice(6) : "Cliente associado");
  const custom=validQuotas(settings.quotas,ids,total);
  // A mismatch is not permission to discard or disguise a saved allocation.
  const saved= settings.quotas;
  const quotas=saved ?? equalShares(total,ids);
  const quotaTotal=Object.values(quotas).reduce((sum,v)=>sum+v,0);
  const displayedIds=[...ids,...Object.keys(quotas).filter(id=>!ids.includes(id))];
  const sameTravelers=ids.length===Object.keys(quotas).length&&ids.every(id=>Object.hasOwn(quotas,id));
  const mismatch=Boolean(saved&&!custom);
  const paid:Shares=Object.fromEntries(ids.map(id=>[id,0]));
  const receipts=detail.receipts.filter(customerReceipt);
  let pending=0;
  for(const receipt of receipts) {
    const shares=attributed(receipt,settings,ids);
    if(!shares){pending++;continue;}
    for(const [id,cents] of Object.entries(shares)) paid[id]+=receipt.kind==="customer_refund" ? -cents : cents;
  }
  async function save(shares:Shares|null,receipt:Receipt|null) {
    if(busy)return;
    setBusy(true);setError("");
    try {
      const response=await authorizedFetch("/api/crm/finance",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({trip_id:detail.summary.trip_id,expected_version:detail.summary.version,revision:settings.revision,
          action:receipt?"split_receipt":"split_quotas",id:receipt?.id ?? null,shares})});
      const result=await response.json();
      if(!response.ok) throw new Error(result.error || "Não foi possível guardar.");
      setLoaded(current=>current && {...current,settings:result.settings});setEdit(null);
    }catch(cause){setError(cause instanceof Error ? cause.message : "Não foi possível guardar.");}
    finally{setBusy(false);}
  }
  function submit(event:FormEvent) {
    event.preventDefault();if(!edit)return;
    const shares=Object.fromEntries(ids.map(id=>[id,Math.round(Number(edit.fields[id] || 0)*100)]));
    if(!validShares(shares,ids,edit.target)){setError("A soma tem de ser "+money(edit.target)+".");return;}
    void save(shares,edit.receipt);
  }
  const paidTotal=Object.values(paid).reduce((sum,v)=>sum+v,0);
  const pinned = Boolean(saved) || pending < receipts.length;
  if (!open && !pinned) return <button type="button" className={officeSecondary} onClick={()=>setOpen(true)}>Dividir por viajante</button>;

  async function loadHistory(offset=0) {
    if(historyBusy)return;
    setHistoryBusy(true);setHistoryError("");
    try{
      const response=await authorizedFetch("/api/crm/finance?split_history=1&trip_id="+encodeURIComponent(detail.summary.trip_id)+"&offset="+offset);
      const data=await response.json();
      if(!response.ok)throw Error(data.error||"Não foi possível consultar o histórico.");
      const page=data as HistoryPage;
      setHistory(current=>offset&&current?{revisions:[...current.revisions,...page.revisions],nextOffset:page.nextOffset,names:{...current.names,...page.names}}:page);
    }catch(cause){setHistoryError(cause instanceof Error?cause.message:"Não foi possível consultar o histórico.");}
    finally{setHistoryBusy(false);}
  }
  async function saveDeadline(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deadline || !scheduleRemainder || financeBusy) return;
    setScheduleError("");
    try { await scheduleRemainder.save(deadline); setDeadline(""); }
    catch (cause) { setScheduleError(cause instanceof Error ? cause.message : "Não foi possível guardar o prazo."); }
  }

  return <div className="mt-3 space-y-3 rounded-xl border border-slate-200 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Pagamentos por viajante</h4>
      {!pinned && <button type="button" className={officeSecondary} onClick={()=>setOpen(false)}>Fechar divisão por viajante</button>}
    </div>
    {feedback}
    {mismatch && <div role="alert" className="space-y-1 rounded-lg border border-amber-500 p-3 text-sm"><p className="font-semibold">Quotas personalizadas preservadas · revisão {settings.revision}</p><p>Os valores guardados estão visíveis abaixo. Não foram substituídos por uma divisão igual.</p><p>Total atual da reserva: {money(total)} · Total das quotas guardadas: {money(quotaTotal)} · Diferença (reserva menos quotas): {money(total-quotaTotal)}.</p>{!sameTravelers && <p>A lista de viajantes também não coincide. Revê as associações antes de alterar as quotas.</p>}<p>Não uses estes saldos como definitivos até reconciliar a diferença.</p></div>}
    {pending>0 && <p className="text-sm font-semibold">{pending} {pending===1?"movimento por atribuir":"movimentos por atribuir"}. A coluna «Já pago» inclui os valores atribuídos.</p>}
    <div className="overflow-x-auto"><table className="w-full text-left text-sm tabular-nums">
      <thead><tr><th scope="col">Viajante</th>{["Quota","Já pago","Por pagar"].map(label=><th scope="col" key={label} className="p-2 text-right">{label}</th>)}</tr></thead>
      <tbody>{displayedIds.map(id=>{const current=ids.includes(id),hasQuota=Object.hasOwn(quotas,id);return <tr key={id} className="border-t border-slate-200"><th scope="row" className="py-2">{history?.names[id] || name(id)}{!current && <span className="block text-xs">Viajante da divisão guardada ({id.slice(0,8)})</span>}{current&&<button type="button" className="block text-sm font-semibold text-orange-800 underline" onClick={()=>onPay(id)}>Registar pagamento</button>}</th>
        {[hasQuota?quotas[id]:null,current?paid[id]:null,current&&hasQuota?quotas[id]-paid[id]:null].map((v,i)=><td key={i} className="whitespace-nowrap p-2 text-right">{v==null?"—":money(v)}</td>)}</tr>;})}</tbody>
      <tfoot><tr className="border-t border-slate-200 font-bold"><th>{mismatch?"Total guardado":"Total"}</th>{[quotaTotal,paidTotal,sameTravelers?quotaTotal-paidTotal:null].map((v,i)=><td key={i} className="whitespace-nowrap p-2 text-right">{v==null?"—":money(v)}</td>)}</tr></tfoot>
    </table></div>
    {nextPayment && <p className="text-sm">Próximo pagamento previsto · {formatFinanceDate(nextPayment.due_on)} · {money(Math.round(nextPayment.amount_remaining*100))}</p>}
    {scheduleRemainder && <form onSubmit={saveDeadline} className="flex flex-wrap items-end gap-3">
      <label className="text-sm">Prazo para o restante da reserva ({money(Math.round(scheduleRemainder.balance*100))})
        <input type="date" className={officeInput} required min={scheduleRemainder.earliest} value={deadline} onChange={event=>setDeadline(event.target.value)}/>
      </label>
      <button type="submit" className={officeSecondary} disabled={financeBusy}>Guardar prazo</button>
    </form>}
    {scheduleError && <p role="alert" className="text-sm text-red-700">{scheduleError}</p>}
    <button className={officeSecondary} type="button" disabled={busy} onClick={()=>setEdit({receipt:null,target:total,fields:asFields(quotas)})}>Ajustar quotas</button>
    {custom && <button className={officeSecondary} type="button" disabled={busy} onClick={()=>{if(window.confirm("Repor a divisão igual? A revisão personalizada permanece no histórico."))void save(null,null);}}>Repor divisão igual</button>}
    {settings.revision>0&&<button className={officeSecondary} type="button" disabled={historyBusy} onClick={()=>history?setHistory(null):void loadHistory()}>{historyBusy?"A consultar…":history?"Fechar histórico":"Histórico de quotas"}</button>}
    {historyError&&<p role="alert" className="text-sm text-red-700">{historyError}</p>}
    {history&&<div className="space-y-2 border-t pt-3"><h4 className="font-semibold">Histórico de quotas · apenas consulta</h4><p className="text-sm">Cada revisão conserva os valores guardados nessa altura. Os pagamentos atuais não são alterados ao consultar ou pré-preencher uma revisão.</p>
      {history.revisions.map(r=><details key={r.revision} className="rounded-lg border p-3" open={mismatch&&r.revision===settings.revision}><summary className="cursor-pointer font-medium">Revisão {r.revision}{r.revision===settings.revision?" · atual":""}{r.created_at?" · "+new Date(r.created_at).toLocaleString("pt-PT",{timeZone:"Europe/Lisbon"}):""} · {r.quotas?formatMoney(Object.values(r.quotas).reduce((sum,v)=>sum+v,0)/100,r.currency):"Divisão igual"}</summary>{r.quotas&&<><dl className="mt-2 space-y-1 text-sm">{Object.entries(r.quotas).map(([id,cents])=><div key={id} className="flex justify-between gap-3"><dt>{history.names[id]||name(id)}{!ids.includes(id)&&" · "+id.slice(0,8)}</dt><dd>{formatMoney(cents/100,r.currency)}</dd></div>)}</dl>{r.currency===detail.summary.currency&&<button type="button" className={officeSecondary+" mt-2"} disabled={busy} onClick={()=>setEdit({receipt:null,target:total,fields:asFields(r.quotas!)})}>Usar valores como ponto de partida</button>}</>}</details>)}
      {history.nextOffset!==null&&<button type="button" className={officeSecondary} disabled={historyBusy} onClick={()=>void loadHistory(history.nextOffset!)}>Ver revisões anteriores</button>}
    </div>}
    {receipts.length>0 && <div><h4 className="font-semibold">Pagamentos e reembolsos</h4>
      <ul className="divide-y">{receipts.map(r=><li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span>{formatFinanceDate(r.paid_on)} · {receiptKinds[r.kind]} · {formatMoney(r.amount,detail.summary.currency)}{r.reference && " · "+r.reference}</span>
        <button type="button" disabled={busy} className={officeSecondary} onClick={()=>setEdit({receipt:r,target:Math.round(r.amount*100),fields:asFields(attributed(r,settings,ids) ?? {})})}>{attributed(r,settings,ids)?"Editar atribuição":"Atribuir"}</button>
      </li>)}</ul></div>}
    {edit && <form className="space-y-3 border-t pt-3" onSubmit={submit}>
      <h4 className="font-semibold">{edit.receipt ? receiptKinds[edit.receipt.kind]+" · "+formatFinanceDate(edit.receipt.paid_on) : "Quotas da viagem"} · {money(edit.target)}</h4>
      {!edit.receipt&&<p className="text-sm">Total introduzido: {money(ids.reduce((sum,id)=>sum+Math.round(Number(edit.fields[id]||0)*100),0))} · Total a atingir: {money(edit.target)}. Só será guardado quando a soma coincidir com a reserva.</p>}
      {edit.receipt && <label className="block text-sm">Atribuir o valor integral a<select className={officeInput} value="" onChange={e=>{if(e.target.value)setEdit({...edit,fields:asFields({[e.target.value]:edit.target})});}}>
        <option value="">Escolher viajante</option>{ids.map(id=><option key={id} value={id}>{name(id)}</option>)}</select></label>}
      <button type="button" className={officeSecondary} onClick={()=>setEdit({...edit,fields:asFields(equalShares(edit.target,ids))})}>Distribuir igualmente</button>
      <div className="grid gap-2 sm:grid-cols-2">{ids.map(id=><label key={id} className="text-sm">{name(id)} ({detail.summary.currency})
        <input type="number" min="0" max={edit.target/100} step="0.01" className={officeInput} value={edit.fields[id] ?? ""} onChange={e=>setEdit({...edit,fields:{...edit.fields,[id]:e.target.value}})}/></label>)}</div>
      <div className="flex flex-wrap gap-2"><button disabled={busy} className={officeSecondary}>Guardar divisão</button>
        <button disabled={busy} type="button" className={officeSecondary} onClick={()=>setEdit(null)}>Cancelar</button>
        {edit.receipt && attributed(edit.receipt,settings,ids) && <button disabled={busy} type="button" className={officeSecondary} onClick={()=>void save(null,edit.receipt)}>Retirar atribuição</button>}
      </div>
    </form>}
  </div>;
}
