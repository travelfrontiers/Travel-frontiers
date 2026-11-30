import {useEffect, useState, type FormEvent} from "react";
import {formatFinanceDate, formatMoney, receiptKinds, type FinanceDetail, type Receipt} from "@/lib/crm-finance";
import {attributed, customerReceipt, equalShares, payableCents, travelers, validQuotas, validShares, type Shares, type SplitView} from "@/lib/crm-payment-split";
import {officeInput, officeSecondary, type AuthorizedFetch} from "@/lib/crm-office-types";

type Loaded = SplitView & {detail:FinanceDetail};
type Edit = {receipt:Receipt|null; target:number; fields:Record<string,string>};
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
  const quotas=custom && settings.quotas ? settings.quotas : equalShares(total,ids);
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
  const pinned = custom || pending < receipts.length;
  if (!open && !pinned) return <button type="button" className={officeSecondary} onClick={()=>setOpen(true)}>Dividir por viajante</button>;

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
    {settings.quotas && !custom && <p role="status">A reserva mudou. Revê a nova divisão igual antes de ajustar as quotas.</p>}
    {pending>0 && <p className="text-sm font-semibold">{pending} {pending===1?"movimento por atribuir":"movimentos por atribuir"}. A coluna «Já pago» inclui os valores atribuídos.</p>}
    <div className="overflow-x-auto"><table className="w-full text-left text-sm tabular-nums">
      <thead><tr><th scope="col">Viajante</th>{["Quota","Já pago","Por pagar"].map(label=><th scope="col" key={label} className="p-2 text-right">{label}</th>)}</tr></thead>
      <tbody>{ids.map(id=><tr key={id} className="border-t border-slate-200"><th scope="row" className="py-2">{name(id)}<button type="button" className="block text-sm font-semibold text-orange-800 underline" onClick={()=>onPay(id)}>Registar pagamento</button></th>
        {[quotas[id] ?? 0,paid[id],(quotas[id] ?? 0)-paid[id]].map((v,i)=><td key={i} className="whitespace-nowrap p-2 text-right">{money(v)}</td>)}</tr>)}</tbody>
      <tfoot><tr className="border-t border-slate-200 font-bold"><th>Total</th>{[total,paidTotal,total-paidTotal].map((v,i)=><td key={i} className="whitespace-nowrap p-2 text-right">{money(v)}</td>)}</tr></tfoot>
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
    {custom && <button className={officeSecondary} type="button" disabled={busy} onClick={()=>void save(null,null)}>Repor divisão igual</button>}
    {receipts.length>0 && <div><h4 className="font-semibold">Pagamentos e reembolsos</h4>
      <ul className="divide-y">{receipts.map(r=><li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span>{formatFinanceDate(r.paid_on)} · {receiptKinds[r.kind]} · {formatMoney(r.amount,detail.summary.currency)}{r.reference && " · "+r.reference}</span>
        <button type="button" disabled={busy} className={officeSecondary} onClick={()=>setEdit({receipt:r,target:Math.round(r.amount*100),fields:asFields(attributed(r,settings,ids) ?? {})})}>{attributed(r,settings,ids)?"Editar atribuição":"Atribuir"}</button>
      </li>)}</ul></div>}
    {edit && <form className="space-y-3 border-t pt-3" onSubmit={submit}>
      <h4 className="font-semibold">{edit.receipt ? receiptKinds[edit.receipt.kind]+" · "+formatFinanceDate(edit.receipt.paid_on) : "Quotas da viagem"} · {money(edit.target)}</h4>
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
