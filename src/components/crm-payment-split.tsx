import {Fragment, useState, type FormEvent, type ReactNode} from "react";
import {formatFinanceDate, formatMoney, receiptKinds, type FinanceDetail, type Receipt} from "@/lib/crm-finance";
import {TravellerPrices} from "./crm-traveller-prices";
import {type PricePlan,attributed, customerReceipt, equalShares, payableCents, travelers, validQuotas, validShares, type Shares, type SplitSettings} from "@/lib/crm-payment-split";
import {officeInput, officeSecondary, type AuthorizedFetch} from "@/lib/crm-office-types";

type Edit = {receipt:Receipt|null; target:number; fields:Record<string,string>};
type HistoryRevision={revision:number;currency:string;quotas:Shares|null;prices?:PricePlan;created_at:string|null};
type HistoryPage={revisions:HistoryRevision[];nextOffset:number|null;names:Record<string,string>};
const asFields = (shares:Shares) => Object.fromEntries(Object.entries(shares).map(([id,cents])=>[id,(cents/100).toFixed(2)]));

type ScheduleRemainder = {balance:number; earliest?:string; save:(date:string)=>Promise<void>};
export function PaymentSplit({onSettings,detail:parent,authorizedFetch,onPay,scheduleRemainder,nextPayment,busy:financeBusy,activePayer,paymentEditor,onRefresh}:{
  onSettings?:(settings:SplitSettings)=>void;
  detail:FinanceDetail;authorizedFetch:AuthorizedFetch;onPay:(id:string,balanceCents:number|null)=>void;
  scheduleRemainder?:ScheduleRemainder;nextPayment?:{due_on:string;amount_remaining:number};busy:boolean;activePayer?:string;paymentEditor?:ReactNode;onRefresh:()=>Promise<void>;
}) {
  const [open,setOpen]=useState(false);
  const [deadline,setDeadline]=useState("");
  const [scheduleError,setScheduleError]=useState("");
  const [localSplit,setLocalSplit]=useState<{parent:FinanceDetail;settings:SplitSettings}|null>(null);
  const [edit,setEdit]=useState<Edit|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [history,setHistory]=useState<HistoryPage|null>(null);
  const [historyBusy,setHistoryBusy]=useState(false);
  const [historyError,setHistoryError]=useState("");
  const [source,setSource]=useState(parent);
  if(source!==parent){
    if(source.summary.trip_id!==parent.summary.trip_id){setHistory(null);setHistoryError("");}
    setSource(parent);setError("");setEdit(null);
  }
  const settings=localSplit?.parent===parent?localSplit.settings:parent.split_settings;
  const names=parent.traveler_names??{};
  const feedback=error && <p role="alert" className="text-sm text-red-700">{error} <button className="underline" type="button" disabled={busy||financeBusy} onClick={()=>void onRefresh()}>Atualizar divisão</button></p>;
  if(!settings)return <div className="mt-3 rounded-xl border border-slate-200 p-3"><h4 className="font-semibold">Pagamentos por viajante</h4><p role="alert" className="mt-1 text-sm">Não foi possível consultar as quotas guardadas. Não foi aplicada nenhuma divisão automática. <button className="underline font-semibold" type="button" disabled={financeBusy} onClick={()=>void onRefresh()}>Tentar novamente</button></p></div>;
  const revision=settings.revision;
  const detail=parent;
  const staleSettings=financeBusy;
  const editBlocked=busy||financeBusy;
  const ids=travelers(detail), total=payableCents(detail);
  if (!ids.length || total===null) return open ? <p className="mt-3 text-sm">{!ids.length ? "Adiciona os viajantes à reserva para dividir os pagamentos." : "Define o total da reserva para dividir os pagamentos."}</p> : null;
  const money=(cents:number)=>formatMoney(cents/100,detail.summary.currency);
  const name=(id:string)=>names[id] || (id.startsWith("guest-") ? "Viajante sem ficha "+id.slice(6) : "Cliente associado");
  const custom=validQuotas(settings.quotas,ids,total);
  // A mismatch is not permission to discard or disguise a saved allocation.
  const saved= settings.quotas;
  const quotas=saved ?? {};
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
  async function save(shares:Shares|null,receipt:Receipt|null,prices?:PricePlan) {
    if(editBlocked)return false;
    setBusy(true);setError("");
    try {
      const response=await authorizedFetch("/api/crm/finance",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({trip_id:detail.summary.trip_id,expected_version:detail.summary.version,revision,
          action:receipt?"split_receipt":"split_quotas",id:receipt?.id ?? null,shares,prices})});
      const result=await response.json();
      if(!response.ok) throw new Error(result.error || "Não foi possível guardar.");
      setLocalSplit({parent,settings:result.settings});onSettings?.(result.settings);setEdit(null);setHistory(null);return true;
    }catch(cause){setError(cause instanceof Error ? cause.message : "Não foi possível guardar.");return false;}
    finally{setBusy(false);}
  }
  function pricesSave(shares:Shares,plan:PricePlan){return save(shares,null,plan)}
  function submit(event:FormEvent) {
    event.preventDefault();if(!edit)return;
    const shares=Object.fromEntries(ids.map(id=>[id,Math.round(Number(edit.fields[id] || 0)*100)]));
    if(!validShares(shares,ids,edit.target)){setError("A soma tem de ser "+money(edit.target)+".");return;}
    void save(shares,edit.receipt);
  }
  const paidTotal=Object.values(paid).reduce((sum,v)=>sum+v,0);
  const pinned = Boolean(saved) || pending < receipts.length || Boolean(activePayer);
  const ledgerPaid=Math.round(detail.summary.customer_net*100);
  const unallocated=ledgerPaid-paidTotal;
  const ledgerBalance=detail.summary.balance==null?null:Math.round(detail.summary.balance*100);
  const actualScheduled=detail.schedule.reduce((cents,item)=>cents+Math.round(item.amount_remaining*100),0);
  const withoutDeadline=ledgerBalance==null?null:Math.max(0,ledgerBalance-actualScheduled);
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
    {!saved&&<p className="text-sm">Preços individuais por definir. O total da reserva mantém-se inalterado.</p>}
    <TravellerPrices key={revision+":"+ids.join(",")} ids={ids} name={name} money={money} total={total} saved={saved} plan={settings.prices} busy={editBlocked} onSave={pricesSave}/>

    {staleSettings&&<p role="status" className="text-xs text-slate-500">A atualizar atribuições…</p>}
    <div className="grid gap-2 sm:grid-cols-3">
      <div className="rounded-lg border p-3"><p className="text-xs text-slate-500">Recebido na reserva</p><p className="text-lg font-bold tabular-nums">{money(ledgerPaid)}</p></div>
      <div className="rounded-lg border p-3"><p className="text-xs text-slate-500">Saldo da reserva</p><p className="text-lg font-bold tabular-nums">{ledgerBalance==null?"—":money(ledgerBalance)}</p></div>
      <div className="rounded-lg border p-3"><p className="text-xs text-slate-500">Próximo prazo{nextPayment?" · "+formatFinanceDate(nextPayment.due_on):""}</p><p className="text-lg font-bold tabular-nums">{nextPayment?money(Math.round(nextPayment.amount_remaining*100)):"Sem prazo pendente"}</p>{withoutDeadline!=null&&withoutDeadline>0&&<p className="text-xs text-orange-700">{money(withoutDeadline)} sem prazo</p>}</div>
    </div>
    {mismatch && <div role="alert" className="rounded-lg border border-amber-500 px-3 py-2 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><span><strong>Quotas preservadas · diferença {money(total-quotaTotal)}</strong>{!sameTravelers&&" · Viajantes alterados"}</span><button className="underline font-semibold" type="button" disabled={editBlocked} onClick={()=>setEdit({receipt:null,target:total,fields:asFields(quotas)})}>Rever diferença</button></div><p>Reserva {money(total)} · quotas {money(quotaTotal)}. Saldos individuais provisórios; nenhum valor foi redistribuído.</p></div>}
    {(pending>0||unallocated!==0) && <p className="text-sm font-semibold">{pending} movimento(s) por atribuir · Diferença entre recebido e atribuído: {money(unallocated)}. A coluna «Já pago» inclui os valores atribuídos.</p>}
    <div className="overflow-x-auto"><table className="w-full text-left text-sm tabular-nums">
      <thead><tr><th scope="col">Viajante</th>{["Quota","Já pago","Por pagar"].map(label=><th scope="col" key={label} className="p-2 text-right">{label}</th>)}<th scope="col" className="p-2 text-right">Ação</th></tr></thead>
      <tbody>{displayedIds.map(id=>{const current=ids.includes(id),hasQuota=Object.hasOwn(quotas,id),balance=current&&hasQuota?quotas[id]-paid[id]:null;return <Fragment key={id}><tr className="border-t border-slate-200"><th scope="row" className="py-2 font-medium">{history?.names[id] || name(id)}{settings.prices?.[id]&&<span className="block text-xs font-normal">
          Base {money(settings.prices[id].base)}{settings.prices[id].extras.map((x,i)=><span className="block" key={i}>{x.label} · {money(x.amount)}</span>)}
          {settings.prices[id].deadline&&"Prazo · "+formatFinanceDate(settings.prices[id].deadline!)}
        </span>}{!current && <span className="block text-xs">Viajante da divisão guardada ({id.slice(0,8)})</span>}</th>
        <td className="whitespace-nowrap p-2 text-right">{hasQuota?money(quotas[id]):"—"}</td><td className="whitespace-nowrap p-2 text-right">{current?money(paid[id]):"—"}</td>
        <td className={"whitespace-nowrap p-2 text-right font-semibold "+(balance===0?"text-emerald-600":balance!=null&&balance>0?"text-orange-700":"")}>{balance==null?"—":balance===0?"Liquidado":balance<0?money(-balance)+" a mais":money(balance)}</td>
        <td className="p-2 text-right">{current&&<button type="button" disabled={financeBusy||staleSettings} aria-expanded={activePayer===id} className={officeSecondary+" whitespace-nowrap"} onClick={()=>onPay(id,balance)}>{activePayer===id?"Fechar":balance===0?"Registar outro":"+ Pagamento"}</button>}</td></tr>
        {current&&activePayer===id&&paymentEditor&&<tr><td colSpan={5} className="py-2">{paymentEditor}</td></tr>}</Fragment>;})}</tbody>
      <tfoot><tr className="border-t border-slate-200 font-bold"><th>{mismatch?"Total quotas":"Total"}</th>{[saved?quotaTotal:null,paidTotal,sameTravelers?quotaTotal-paidTotal:null].map((v,i)=><td key={i} className="whitespace-nowrap p-2 text-right">{v==null?"—":money(v)}</td>)}<td/></tr></tfoot>
    </table></div>
    {mismatch&&sameTravelers&&ledgerBalance!=null&&<p className="text-xs text-slate-500">Saldo individual somado: {money(quotaTotal-paidTotal)} · saldo oficial da reserva: {money(ledgerBalance)}.</p>}
    {scheduleRemainder && <form onSubmit={saveDeadline} className="flex flex-wrap items-end gap-3">
      <label className="text-sm">Prazo para o restante da reserva ({money(Math.round(scheduleRemainder.balance*100))})
        <input type="date" className={officeInput} required min={scheduleRemainder.earliest} value={deadline} onChange={event=>setDeadline(event.target.value)}/>
      </label>
      <button type="submit" className={officeSecondary} disabled={financeBusy}>Guardar prazo</button>
    </form>}
    {scheduleError && <p role="alert" className="text-sm text-red-700">{scheduleError}</p>}
    {saved&&!settings.prices&&<button className={officeSecondary} type="button" disabled={editBlocked} onClick={()=>setEdit({receipt:null,target:total,fields:asFields(quotas)})}>Ajustar apenas totais</button>}
    {custom && !settings.prices && <button className={officeSecondary} type="button" disabled={editBlocked} onClick={()=>{if(window.confirm("Repor a divisão igual? A revisão personalizada permanece no histórico."))void save(equalShares(total,ids),null);}}>Dividir igualmente</button>}
    {settings.revision>0&&<button className={officeSecondary} type="button" disabled={historyBusy} onClick={()=>history?setHistory(null):void loadHistory()}>{historyBusy?"A consultar…":history?"Fechar histórico":"Histórico de quotas"}</button>}
    {historyError&&<p role="alert" className="text-sm text-red-700">{historyError}</p>}
    {history&&<div className="space-y-2 border-t pt-3"><h4 className="font-semibold">Histórico de quotas · apenas consulta</h4><p className="text-sm">Cada revisão conserva os valores guardados nessa altura. Os pagamentos atuais não são alterados ao consultar ou pré-preencher uma revisão.</p>
      {history.revisions.map(r=><details key={r.revision} className="rounded-lg border p-3" open={mismatch&&r.revision===settings.revision}><summary className="cursor-pointer font-medium">Revisão {r.revision}{r.revision===settings.revision?" · atual":""}{r.created_at?" · "+new Date(r.created_at).toLocaleString("pt-PT",{timeZone:"Europe/Lisbon"}):""} · {r.quotas?formatMoney(Object.values(r.quotas).reduce((sum,v)=>sum+v,0)/100,r.currency):"Divisão igual"}</summary>{r.quotas&&<><dl className="mt-2 space-y-1 text-sm">{Object.entries(r.quotas).map(([id,cents])=><div key={id} className="flex justify-between gap-3"><dt>{history.names[id]||name(id)}{!ids.includes(id)&&" · "+id.slice(0,8)}</dt><dd>{formatMoney(cents/100,r.currency)}{r.prices?.[id]?.extras.map((x,i)=><span key={i} className="block text-xs">{x.label} · {formatMoney(x.amount/100,r.currency)}</span>)}</dd></div>)}</dl>{!settings.prices&&r.currency===detail.summary.currency&&<button type="button" className={officeSecondary+" mt-2"} disabled={editBlocked} onClick={()=>setEdit({receipt:null,target:total,fields:asFields(r.quotas!)})}>Usar valores como ponto de partida</button>}</>}</details>)}
      {history.nextOffset!==null&&<button type="button" className={officeSecondary} disabled={historyBusy} onClick={()=>void loadHistory(history.nextOffset!)}>Ver revisões anteriores</button>}
    </div>}
    {receipts.length>0 && <details open={pending>0||edit?.receipt!=null||undefined}><summary className="cursor-pointer font-semibold">Atribuições de pagamentos · {receipts.length} movimento(s){pending>0?" · "+pending+" por atribuir":""}</summary>
      <ul className="divide-y">{receipts.map(r=><li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <div><span className="font-medium">{formatFinanceDate(r.paid_on)} · {formatMoney(r.amount,detail.summary.currency)}</span> <span className="text-slate-500">· {receiptKinds[r.kind]}{r.reference && " · "+r.reference}</span><p className="text-xs text-slate-500">{Object.entries(attributed(r,settings,ids)??{}).map(([id,cents])=>name(id)+" · "+money(cents)).join(" / ")||"Sem atribuição"}</p></div>
        <button type="button" disabled={editBlocked} className={officeSecondary} onClick={()=>setEdit({receipt:r,target:Math.round(r.amount*100),fields:asFields(attributed(r,settings,ids) ?? {})})}>{attributed(r,settings,ids)?"Editar atribuição":"Atribuir"}</button>
      </li>)}</ul></details>}
    {edit && <form className="space-y-3 border-t pt-3" onSubmit={submit}>
      <h4 className="font-semibold">{edit.receipt ? receiptKinds[edit.receipt.kind]+" · "+formatFinanceDate(edit.receipt.paid_on) : "Quotas da viagem"} · {money(edit.target)}</h4>
      {!edit.receipt&&<p className="text-sm">Total introduzido: {money(ids.reduce((sum,id)=>sum+Math.round(Number(edit.fields[id]||0)*100),0))} · Total a atingir: {money(edit.target)}. Só será guardado quando a soma coincidir com a reserva.</p>}
      {edit.receipt && <label className="block text-sm">Atribuir o valor integral a<select className={officeInput} value="" onChange={e=>{if(e.target.value)setEdit({...edit,fields:asFields({[e.target.value]:edit.target})});}}>
        <option value="">Escolher viajante</option>{ids.map(id=><option key={id} value={id}>{name(id)}</option>)}</select></label>}
      <button type="button" className={officeSecondary} onClick={()=>setEdit({...edit,fields:asFields(equalShares(edit.target,ids))})}>Distribuir igualmente</button>
      <div className="grid gap-2 sm:grid-cols-2">{ids.map(id=><label key={id} className="text-sm">{name(id)} ({detail.summary.currency})
        <input type="number" min="0" max={edit.target/100} step="0.01" className={officeInput} value={edit.fields[id] ?? ""} onChange={e=>setEdit({...edit,fields:{...edit.fields,[id]:e.target.value}})}/></label>)}</div>
      <div className="flex flex-wrap gap-2"><button disabled={editBlocked} className={officeSecondary}>Guardar divisão</button>
        <button disabled={busy} type="button" className={officeSecondary} onClick={()=>setEdit(null)}>Cancelar</button>
        {edit.receipt && attributed(edit.receipt,settings,ids) && <button disabled={busy} type="button" className={officeSecondary} onClick={()=>void save(null,edit.receipt)}>Retirar atribuição</button>}
      </div>
    </form>}
  </div>;
}
