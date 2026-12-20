"use client";
import {scheduleCrmRead} from "./crm-read";
import styles from "./crm-studio-tool.module.css";


import {useCallback,useEffectEvent,useEffect,useRef,useState,type FormEvent} from "react";
import {addDays,lisbonDay} from "@/lib/crm-calendar";
import {commissionRulesVersion,roundEuro,suggestTripCommission,tripPrices} from "@/lib/commission";
import {hasPendingBalance,formatMoney,formatFinanceDate,receiptKinds,receiptMethods,receiptParties,type FinanceDetail,type FinanceSummary,type PaymentSchedule,type Receipt} from "@/lib/crm-finance";
import {officeInput as input,officeButton as primary,officeSecondary as secondary,type AuthorizedFetch} from "@/lib/crm-office-types";
import {TripCommissionCalculator} from "./commission-calculator";
import type {TripFinanceTab} from "./crm-trip-tabs";
import CrmDriveDocuments from "./crm-drive-documents";
import CrmStoredDocument from "./crm-stored-document";
import { CrmTripDiscounts } from "./crm-trip-discounts";
import { travelers } from "@/lib/crm-payment-split";
import accountStyles from "./crm-account.module.css";
import {ChevronRight} from "lucide-react";
import CrmBilling from "./crm-billing";
import { PaymentSplit } from "./crm-payment-split";
import CrmCommissionReview from "./crm-commission-review";

const panel="rounded-2xl border border-slate-200 bg-white p-5";
const field="block space-y-1 text-sm font-medium";
const todayInLisbon=()=>lisbonDay(new Date().toISOString());
const tripLabel=(trip:FinanceSummary)=>[trip.destination||"Destino por definir",trip.client_name,trip.reference].filter(Boolean).join(" · ");
type Mutation=(action:string,data?:Record<string,unknown>)=>Promise<void>;
type Editor={type:"total"}|{type:"commission"}|{type:"schedule";item?:PaymentSchedule}|{type:"receipt";item?:Receipt;payerId?:string;openingBalanceCents?:number|null;commission?:boolean};

function useFinanceList(authorizedFetch:AuthorizedFetch,alerts=false) {
  const [trips,setTrips]=useState<FinanceSummary[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    const cancel=scheduleCrmRead(()=>{
    setLoading(true);
    setError("");
    authorizedFetch("/api/crm/finance"+(alerts?"?alerts=true":""),{signal:controller.signal})
      .then(async response=>{
        const data=await response.json();
        if(!response.ok) throw new Error(data.error);
        if(!controller.signal.aborted) setTrips(data.trips);
      })
      .catch(cause=>{if(!controller.signal.aborted)setError(cause.message||"Não foi possível carregar os pagamentos.");})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    });
    return ()=>{cancel();controller.abort();};
  },[authorizedFetch,alerts]);
  return {trips,loading,error};
}

export function CrmPaymentAlerts({authorizedFetch,onOpen}:{authorizedFetch:AuthorizedFetch;onOpen:(tripId:string)=>void}) {
  const {trips,loading,error}=useFinanceList(authorizedFetch,true);
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-lg font-bold">Pagamentos a acompanhar</h3>
        <p className="text-sm text-slate-500">Prestações atrasadas ou com prazo nos próximos 7 dias.</p></div>
      <button className={secondary} onClick={()=>onOpen("")}>Ver pagamentos</button>
    </div>
    {loading?<p className="mt-3 text-sm text-slate-500" role="status">A carregar prazos…</p>:error?<p role="alert" className="mt-3 text-sm text-red-700">{error}</p>:
      trips.length===0?<p className="mt-3 text-sm text-slate-500">Sem pagamentos a acompanhar.</p>:
      <ul className="mt-4 space-y-2">
        {trips.slice(0,6).map(trip=><li key={trip.trip_id}>
          <button onClick={()=>onOpen(trip.trip_id)} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-left">
            <span><strong className="block text-sm">{tripLabel(trip)}</strong><span className="text-xs text-slate-500">Prazo {trip.next_due_on?formatFinanceDate(trip.next_due_on):"por definir"}</span></span>
            <span className={trip.overdue_amount>0?"text-sm font-semibold text-red-700":"text-sm font-semibold text-orange-800"}>
              {trip.overdue_amount>0?formatMoney(trip.overdue_amount,trip.currency)+" em atraso":formatMoney(trip.due_soon_amount,trip.currency)+" a vencer"}
            </span>
          </button>
        </li>)}
      </ul>}
  </section>;
}

function FinanceOverview({authorizedFetch,onOpen,onReceipt}:{onReceipt?:(id:string)=>void;authorizedFetch:AuthorizedFetch;onOpen:(id:string)=>void}) {
  const {trips,loading,error}=useFinanceList(authorizedFetch);
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("pending");
  const filters=[["pending","Em falta"],["overdue","Em atraso"],["upcoming","A vencer em 7 dias"],["all","Todas"]] as const;
  const visible=trips.filter(trip=>{
    const text=tripLabel(trip).toLocaleLowerCase("pt-PT");
    if(!text.includes(query.trim().toLocaleLowerCase("pt-PT"))) return false;
    if(filter==="all")return true;
    if(!hasPendingBalance(trip))return false;
    if(filter==="overdue")return trip.overdue_amount>0;
    if(filter==="upcoming")return trip.due_soon_amount>0;
    return true;
  });
  const currencies=Array.from(new Set(visible.filter(t=>t.status!=="cancelled").map(t=>t.currency))).sort();
  return <section className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-bold">Pagamentos</h2>
      <label className="w-full sm:max-w-sm"><span className="sr-only">Pesquisar viagem</span><input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Destino, cliente ou referência" className={input}/></label>
    </div>
    <nav aria-label="Filtrar pagamentos" className={styles.paymentFilters}>
      {filters.map(([id,label])=><button type="button" key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}
    </nav>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {currencies.map(currency=>{
      const group=visible.filter(trip=>trip.currency===currency&&trip.status!=="cancelled");
      const total=(getValue:(trip:FinanceSummary)=>number)=>formatMoney(roundEuro(group.reduce((sum,trip)=>sum+getValue(trip),0)),currency);
      return <div key={currency} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MoneyCard label="Recebido de clientes" value={total(trip=>trip.customer_net)}/>
        <MoneyCard label="Saldo de clientes em falta" value={total(trip=>Math.max(0,trip.balance??0))}/>
        <MoneyCard label="Prestações em atraso" value={total(trip=>trip.archived_at?0:trip.overdue_amount)} warning={group.some(trip=>!trip.archived_at&&trip.overdue_amount>0)}/>
        <MoneyCard label="Comissão recebida" value={total(trip=>trip.commission_net)}/>
      </div>;
    })}
    {!loading&&!error&&visible.length>0&&<p className="text-sm text-slate-500">{visible.length===1?"1 viagem":visible.length+" viagens"} · Totais da seleção, excluindo canceladas</p>}
    {loading?<p role="status">A carregar pagamentos…</p>:!error&&visible.length===0?<p className={panel+" text-sm text-slate-500"}>{!trips.length?"Cria uma viagem em «Viagens» para começar.":filter==="pending"&&!query.trim()?"Não há pagamentos em falta. Consulta o histórico em «Todas».":"Sem viagens para estes filtros."}</p>:
      <ul className={styles.rows}>
        {visible.map(t=><li key={t.trip_id} className={styles.record}>
          <button className="text-left" onClick={()=>onOpen(t.trip_id)}><strong className={styles.name}>{tripLabel(t)}</strong>
          <small>{t.archived_at?"Arquivada · ":t.status==="cancelled"?"Cancelada · ":""}Reserva {formatMoney(t.total_amount,t.currency)}</small></button>
          <div><small>Recebido</small>{formatMoney(t.customer_net,t.currency)}</div>
          <div><small>{Number(t.balance)<0?"Excedente":"Em falta"}</small><strong>{formatMoney(t.balance==null?null:Math.abs(t.balance),t.currency)}</strong>
          {!t.archived_at&&t.overdue_amount>0&&t.status!=="cancelled"&&<p className="text-xs text-red-700">{formatMoney(t.overdue_amount,t.currency)} em atraso</p>}</div>
          <div className={styles.actions}>
          {onReceipt&&!t.archived_at&&t.status!=="cancelled"&&t.total_amount!=null&&Number(t.balance)>0&&<button onClick={()=>onReceipt(t.trip_id)}>Registar pagamento</button>}
          <button onClick={()=>onOpen(t.trip_id)}>Detalhes</button></div>
        </li>)}
      </ul>}
  </section>;
}

function MoneyCard({label,value,warning=false}:{label:string;value:string;warning?:boolean}) {
  return <div className={panel}><p className="text-sm text-slate-500">{label}</p>
    <p className={"mt-2 text-xl font-bold tabular-nums "+(warning?"text-red-700":"")}>{value}</p></div>;
}

function PaymentEditor({editor,detail,busy,onSubmit,onClose}:{editor:Exclude<Editor,{type:"commission"}>;detail:FinanceDetail;busy:boolean;onSubmit:Mutation;onClose:()=>void}) {
  const total=detail.summary.total_amount??0;
  const available=roundEuro(total-detail.summary.scheduled_total);
  const [kind,setKind]=useState<Receipt["kind"]>(editor.type==="receipt"?editor.item?.kind||(editor.commission?"commission_payment":"customer_payment"):"customer_payment");
  const currency=detail.summary.currency;
  const commissionMovement=editor.type==="receipt" && Boolean(editor.commission || editor.item?.kind.startsWith("commission_"));
  const today=todayInLisbon();
  const titles={total:"Valor total da reserva",schedule:editor.type==="schedule"&&editor.item?"Editar prazo de pagamento":"Agendar pagamento",receipt:editor.type==="receipt"&&editor.item?"Editar movimento":"Registar movimento"};
  const actions={total:"total_save",schedule:"schedule_save",receipt:"receipt_save"};
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values=Object.fromEntries(new FormData(event.currentTarget).entries());
    const id=("item" in editor)?editor.item?.id:undefined;
    await onSubmit(actions[editor.type],{...values,id}).catch(()=>{});
  }
  useEffect(()=>{
    if(editor.type!=="receipt"||editor.item||editor.commission)return;
    const form=document.getElementById("receipt-"+detail.summary.trip_id);
    form?.scrollIntoView({block:"center"});
    form?.querySelector<HTMLInputElement>('input[name="amount"]')?.focus({preventScroll:true});
  },[editor,detail.summary.trip_id]);
  return <form id={editor.type==="receipt" && !editor.item ? (commissionMovement?"commission-receipt-":"receipt-")+detail.summary.trip_id : undefined} onSubmit={submit} className={panel+" space-y-4"}>
    {commissionMovement?<div className="flex flex-wrap gap-3 text-sm">
      <span>Comissão da reserva · <strong>{formatMoney(detail.summary.commission_confirmed??detail.summary.commission_expected,currency)}</strong></span>
      <span>Recebida · <strong>{formatMoney(detail.summary.commission_net,currency)}</strong></span>
      {detail.summary.commission_to_receive!=null&&<span>{detail.summary.commission_to_receive<0?"Recebido a mais":"Por receber"} · <strong>{formatMoney(Math.abs(detail.summary.commission_to_receive),currency)}</strong></span>}
      {!!detail.summary.additional_commissions?.length&&<p>Regista aqui apenas a comissão da reserva. Os seguros adicionais têm registo próprio.</p>}
    </div>:<h3 className="text-lg font-semibold">{titles[editor.type]}</h3>}
    {editor.type==="total"&&<label className={field}>Total ({currency})<input name="amount" type="number" min="0" max="9999999999.99" step="0.01" required defaultValue={detail.summary.total_amount??""} className={input}/></label>}
    {editor.type==="schedule"&&<div className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="label" value={editor.item?.label || "Pagamento"}/>
      <label className={field}>Montante previsto ({currency})<input name="amount" required type="number" min="0.01" step="0.01" max={roundEuro(available+(editor.item?.amount??0))} defaultValue={editor.item?.amount??available} className={input}/></label>
      <label className={field}>Data prevista de pagamento<input name="due_on" type="date" required defaultValue={editor.item?.due_on||""} className={input}/></label>
      {detail.summary.customer_net>0 && <p className="text-sm text-slate-600 sm:col-span-2">Os pagamentos já recebidos abatem aos montantes previstos por ordem de data.</p>}
    </div>}
    {editor.type==="receipt"&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className={field}>Tipo<select name="kind" value={kind} onChange={event=>setKind(event.target.value as Receipt["kind"])} className={input}>
        {Object.entries(receiptKinds).filter(([id])=>id.startsWith("commission_")===commissionMovement).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      {!commissionMovement && !editor.item && <label className={field}>Viajante<select key={editor.payerId || "new"} name="payer_id" defaultValue={editor.payerId || ""} className={input}>
        <option value="">Pagamento da viagem (sem atribuição)</option>
        {travelers(detail).map(id=><option key={id} value={id}>{detail.traveler_names?.[id] || (id.startsWith("guest-") ? "Viajante sem ficha "+id.slice(6) : "Cliente associado")}</option>)}
      </select></label>}
      <label className={field}>Valor ({currency})<input name="amount" autoFocus={commissionMovement} required type="number" min="0.01" max="9999999999.99" step="0.01" defaultValue={editor.item?.amount??""} className={input}/></label>
      <label className={field}>Data do movimento<input name="paid_on" required type="date" max={today} defaultValue={editor.item?.paid_on||today} className={input}/></label>
      <label className={field}>Confirmado por<select name="received_by" defaultValue={editor.item?.received_by||"agency"} className={input}>{Object.entries(receiptParties).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label className={field}>Meio<select name="method" defaultValue={editor.item?.method||"transfer"} className={input}>{Object.entries(receiptMethods).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label className={field}>Referência<input name="reference" maxLength={160} defaultValue={editor.item?.reference||""} className={input}/></label>
      <label className={field+" sm:col-span-2"}>Comprovativo associado<select name="document_id" defaultValue={editor.item?.document_id||""} className={input}><option value="">Sem comprovativo associado</option>{detail.files.map(file=><option key={file.id} value={file.id}>{file.file_name}</option>)}</select></label>
      <label className={field+" sm:col-span-2 lg:col-span-3"}>{kind==="commission_refund"?"Motivo do estorno":"Notas"}<textarea name="notes" required={kind==="commission_refund"} maxLength={2000} rows={2} defaultValue={editor.item?.notes||""} className={input}/></label>
    </div>}
    <div className="flex gap-2"><button disabled={busy} className={primary}>{busy?"A guardar…":"Guardar"}</button><button type="button" disabled={busy} className={secondary} onClick={onClose}>Cancelar</button></div>
  </form>;
}

function QuickTravelerPayment({payerId,openingBalanceCents,detail,busy,error,onSubmit,onClose}:{payerId:string;openingBalanceCents:number|null;detail:FinanceDetail;busy:boolean;error:string;onSubmit:Mutation;onClose:()=>void}){
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const values=Object.fromEntries(new FormData(event.currentTarget).entries());
    await onSubmit("receipt_save",{...values,kind:"customer_payment",payer_id:payerId}).catch(()=>{});
  }
  return <form className="space-y-3 rounded-xl border border-orange-300 p-3" onSubmit={submit}>
    <h5 className="font-semibold">Registar pagamento · {detail.traveler_names?.[payerId] || "Viajante selecionado"}</h5>
    {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <label className={field}>Valor ({detail.summary.currency})<input autoFocus name="amount" type="number" min="0.01" max="9999999999.99" step="0.01" required defaultValue={openingBalanceCents!==null && openingBalanceCents>0 ? (openingBalanceCents/100).toFixed(2) : ""} className={input}/></label>
      <label className={field}>Data<input name="paid_on" type="date" required max={todayInLisbon()} defaultValue={todayInLisbon()} className={input}/></label>
      <label className={field}>Meio<select name="method" defaultValue="transfer" className={input}>{Object.entries(receiptMethods).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label className={field}>Confirmado por<select name="received_by" defaultValue="agency" className={input}>{Object.entries(receiptParties).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    </div>
    <details><summary className="cursor-pointer text-sm font-medium">Referência, comprovativo e notas (opcional)</summary><div className="mt-2 grid gap-2 sm:grid-cols-2">
      <label className={field}>Referência<input name="reference" maxLength={160} className={input}/></label>
      <label className={field}>Comprovativo<select name="document_id" defaultValue="" className={input}><option value="">Sem comprovativo associado</option>{detail.files.map(file=><option key={file.id} value={file.id}>{file.file_name}</option>)}</select></label>
      <label className={field+" sm:col-span-2"}>Notas<textarea name="notes" maxLength={2000} rows={2} className={input}/></label>
    </div></details>
    <div className="flex flex-wrap gap-2"><button disabled={busy} className={primary}>{busy?"A guardar…":"Guardar pagamento"}</button><button type="button" disabled={busy} className={secondary} onClick={onClose}>Cancelar</button></div>
  </form>;
}

type TripAccount = {
  dialog?:boolean;
  reviewCommission?:()=>void;
  commissionSummary?:React.ReactNode;
  version?:number;
  focus?:string;
  view:"summary"|"payments"|"billing"|"commission";
  manage:(target:string)=>void;
  upload:React.ReactNode;
  files:React.ReactNode;
};
type CommissionDesk = {
  mode:"receipt"|"history"|"review";
  close:()=>void;
  setBusy:(busy:boolean)=>void;
};
export function FinanceTrip({commissionDesk,account,authorizedFetch,tripId,theme,onChanged,onBack,onOpenTrip,onOpenServices,section,scheduleFocus,receiptFocus,onBackToReservation}:{commissionDesk?:CommissionDesk;account?:TripAccount;authorizedFetch:AuthorizedFetch;tripId:string;theme:"light"|"dark";onChanged:()=>Promise<void>;onBack?:()=>void;onOpenTrip?:()=>void;onOpenServices?:()=>void;section?:TripFinanceTab;scheduleFocus?: {due?: string;id?:string};receiptFocus?: object | null;onBackToReservation?:()=>void}) {
  const billing=account?.view==="billing";
  const [visitedBilling,setVisitedBilling]=useState(billing);
  if(billing&&!visitedBilling)setVisitedBilling(true);
  const [detail,setDetail]=useState<FinanceDetail|null>(null);
  const [editor,setEditor]=useState<Editor|null>(commissionDesk?.mode==="receipt"?{type:"receipt",commission:true}:null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const getDetail=useCallback(async(signal?:AbortSignal)=>{
    const response=await authorizedFetch("/api/crm/finance?include_split=1&trip_id="+encodeURIComponent(tripId),{signal});
    const data=await response.json();
    if(!response.ok) throw new Error(data.error||"Não foi possível carregar a ficha financeira.");
    if(!signal?.aborted) setDetail(data);
  },[authorizedFetch,tripId]);
  useEffect(()=>{
    const controller=new AbortController();
    const cancel=scheduleCrmRead(()=>getDetail(controller.signal).catch(cause=>{if(!controller.signal.aborted)setError(cause.message);})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);}));
    return ()=>{cancel();controller.abort();};
  },[getDetail]);

  // Refresh a mounted trip after a separate commission dialog saves, without remounting its forms.
  const sourceVersion=account?.version;
  const detailVersion=detail?.summary.version;
  useEffect(()=>{
    if(busy||sourceVersion==null||detailVersion==null||sourceVersion<=detailVersion)return;
    const controller=new AbortController();
    const cancel=scheduleCrmRead(()=>getDetail(controller.signal).catch(cause=>{if(!controller.signal.aborted)setError(cause.message);}));
    return ()=>{cancel();controller.abort();};
  },[sourceVersion,detailVersion,getDetail,busy]);
  const loaded=!!detail;
  const deferredTarget=account?.focus;
  useEffect(()=>{
    if(loading||!loaded||!deferredTarget||deferredTarget===tripId+"-panel-payments")return;
    const target=document.getElementById(deferredTarget);
    if(target&&document.getElementById(tripId+"-account-start")?.contains(target)){
      target.focus({preventScroll:true});
      target.scrollIntoView({block:"start"});
    }
  },[loading,loaded,deferredTarget,tripId]);
  const handledSchedule=useRef<object|null>(null);
  useEffect(() => {
    if (!detail || loading || section !== "payments" || !scheduleFocus || handledSchedule.current===scheduleFocus) return;
    handledSchedule.current=scheduleFocus;
    const pending = detail.schedule.filter(item => item.amount_remaining > 0).sort((a,b) => a.due_on.localeCompare(b.due_on));
    const payment = scheduleFocus.id ? pending.find(item=>item.id===scheduleFocus.id) : pending.find(item => item.due_on === scheduleFocus.due) ?? pending[0];
    const target = document.getElementById(payment ? "crm-payment-schedule-" + payment.id : "crm-payment-schedule-" + tripId);
    target?.focus({preventScroll:true});target?.scrollIntoView({block:"start"});
  }, [loading,section,scheduleFocus,tripId,detail]); // Do not jump back after registering a payment.

  // A shortcut is a one-off request. Keep any editor the user already started.
  const handledReceipt = useRef<object|null>(null);
  const handleReceipt=useEffectEvent(() => {
    if (!receiptFocus || handledReceipt.current===receiptFocus || loading || !detail || section!=="payments") return;
    handledReceipt.current=receiptFocus;
    if (busy || editor) {
      setMessage("Tens uma edição em curso. Guarda ou cancela antes de iniciar outro pagamento.");
      return;
    }
    if (detail.summary.total_amount==null || detail.summary.archived_at || detail.summary.status==="cancelled") {
      setMessage(detail.summary.total_amount==null ? "Define o total da reserva antes de registar um pagamento." : "Confirma o estado da viagem antes de registar um pagamento.");
      return;
    }
    setMessage("");
    setEditor({type:"receipt"});
  });
  useEffect(()=>scheduleCrmRead(()=>handleReceipt()), [loading,section,receiptFocus,detail,busy,editor]);

  async function mutate(action:string,data:Record<string,unknown>={}) {
    if(!detail||busy) return;
    if(commissionDesk&&(detail.summary.archived_at||detail.summary.status==="cancelled"||
      (action==="receipt_save"&&detail.summary.status!=="completed")))throw new Error("Movimento indisponível.");
    commissionDesk?.setBusy(true);
    setBusy(true);setError("");setMessage("");
    try {
      const response=await authorizedFetch("/api/crm/finance",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...data,action,trip_id:tripId,expected_version:detail.summary.version})});
      const result=await response.json();
      if(!response.ok) throw new Error(result.error||"Não foi possível guardar.");
      setEditor(null);
      setMessage(action==="commission_save" ? (data.apply_to_total ? "Cálculo aplicado ao total da reserva." : "Estimativa guardada. O total da reserva mantém o valor anterior.") : "Alterações guardadas.");
      try { await Promise.all([getDetail(),onChanged()]); }
      catch (cause) { if(!commissionDesk)throw cause; setError("Registo guardado. Atualiza os dados antes de continuar."); }
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"Não foi possível guardar.");
      throw cause;
    } finally {setBusy(false);commissionDesk?.setBusy(false);}
  }
  function remove(action:string,id?:string) {
    if(window.confirm("Remover este registo da ficha financeira? Os saldos serão recalculados.")) void mutate(action,{id}).catch(()=>{});
  }
  async function reload() {
    setError("");setLoading(true);
    try{await getDetail();}catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível atualizar.");}
    finally{setLoading(false);}
  }
  const back=<div className="flex flex-wrap gap-2">{onBack&&<button className={secondary} onClick={onBack}>← Todos os pagamentos</button>}{onOpenTrip&&<button className={secondary} onClick={onOpenTrip}>Abrir viagem</button>}<button className={secondary} disabled={loading||busy} onClick={()=>void reload()}>Atualizar ficha</button></div>;
  const uploads=visitedBilling&&account&&<div hidden={!billing} className="empty:hidden">{account.upload}</div>;
  if(!detail) return <section className="space-y-4">{uploads}{!loading&&back}
    {loading?<p role="status">A carregar ficha…</p>:<>
      <p role="alert" className="text-red-700">{error}</p>
      <button type="button" className={secondary} onClick={()=>void reload()}>Tentar novamente</button>
      {billing&&account.files}
    </>}</section>;
  const summary=detail.summary,currency=summary.currency;
  const availableCommission=summary.status==="completed"&&!summary.archived_at;
  const commissionReview=!account&&commissionDesk?.mode!=="history"&&commissionDesk?.mode!=="receipt";
  if(commissionDesk&&(summary.status==="cancelled"||(summary.archived_at&&commissionDesk.mode!=="history")||
    (commissionDesk.mode==="receipt"&&!availableCommission)))return <p role="status">O registo de comissões requer uma viagem concluída e ativa.</p>;
  const hasOutstandingBalance=(summary.balance??0)>0;
  const isSettled=summary.balance!==null&&!hasOutstandingBalance;
  const pendingDates = detail.schedule.filter(item => item.amount_remaining > 0).sort((a,b) => a.due_on.localeCompare(b.due_on));
  const nextDate=pendingDates[0]?.due_on;
  const nextPayment=nextDate?{due_on:nextDate,amount_remaining:pendingDates.filter(item=>item.due_on===nextDate).reduce((cents,item)=>cents+Math.round(item.amount_remaining*100),0)/100}:undefined;
  const scheduledBalance=detail.schedule.reduce((total,item)=>total+item.amount_remaining,0);
  const insuranceSales = summary.insurance_sales ?? 0;
  const unscheduledBalance=Math.max(0,roundEuro((summary.balance??0)-scheduledBalance));
  const reservationBalance = roundEuro((summary.balance ?? 0) - insuranceSales);
  const canSchedule = summary.total_amount != null && summary.total_amount > 0 &&
    summary.scheduled_total < summary.total_amount && (insuranceSales ? reservationBalance > 0 : hasOutstandingBalance);
  const unscheduledReservation = roundEuro(reservationBalance-scheduledBalance);
  const latestPendingDate = detail.schedule.reduce<string|undefined>((latest,item)=>
    item.amount_remaining > 0 && (!latest || item.due_on > latest) ? item.due_on : latest,undefined);
  // The financial plan uses gross installments. Receipts and discounts are applied by the existing ledger.
  const remainingPlanAmount = roundEuro((summary.total_amount ?? 0)-summary.scheduled_total);
  const participantDeduction=(detail.discounts ?? []).reduce((total,discount) =>
    discount.kind==="participant" && !discount.included_in_total ? total+discount.amount : total,0);
  const agencyPayable=summary.total_amount===null ? null : roundEuro(summary.total_amount-participantDeduction);
  const today=todayInLisbon(),soon=addDays(today,7);
  const people=(detail.adults??0)+(detail.children_count??0)||detail.traveler_count||1;
  const initialValues=detail.commission?.inputs ?? suggestTripCommission(summary.total_amount ?? 0, people);
  const suggestEstimate=currency==="EUR" && !summary.archived_at && !detail.commission && !detail.manual_commission &&
    summary.commission_confirmed == null && Number(summary.total_amount)>0 && people<=50 &&
    ((detail.adults??0)+(detail.children_count??0)>0 || detail.traveler_count>0);
  const previous=detail.commission?.source;
  const stale=Boolean(previous&&(previous.total_amount!==summary.total_amount||previous.adults!==detail.adults||previous.children_count!==detail.children_count));
  const calculator = editor?.type==="commission"&&<TripCommissionCalculator initialValues={initialValues} theme={theme} financial={{base:summary.total_amount, discount:summary.applied_discount ?? 0, extras:insuranceSales}}
        onSave={(inputs,apply_to_total)=>mutate("commission_save",{inputs,apply_to_total})}/>;
  const payerEditor=editor?.type==="receipt"&&!editor.item&&editor.payerId?editor.payerId:undefined;
  const inlineEditor = editor && editor.type !== "commission" ? <div className="w-full">
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <PaymentEditor key={editor.type + ("item" in editor ? editor.item?.id || "new" : "")} editor={editor}
      detail={detail} busy={busy} onSubmit={mutate} onClose={()=>{if(commissionDesk?.mode==="receipt")commissionDesk.close();else {setEditor(null);setError("");}}} />
  </div> : null;
  const lastCommissionReceipt = detail.receipts.filter(item => item.kind === "commission_payment")
    .reduce<string | null>((latest, item) => latest && latest > item.paid_on ? latest : item.paid_on, null);
  const receiptGroups=([false,true] as const).map(commission=>({commission,items:detail.receipts.filter(item=>item.kind.startsWith("commission_")===commission)}));
  const travelerEditor=payerEditor?<QuickTravelerPayment key={payerEditor} payerId={payerEditor} openingBalanceCents={editor?.type==="receipt" ? editor.openingBalanceCents??null : null} detail={detail} busy={busy} error={error} onSubmit={mutate} onClose={()=>{setEditor(null);setError("");}}/>:null;
  const directEditor=editor?.type==="total" || (editor?.type==="schedule"&&!editor.item) || (editor?.type==="receipt"&&!editor.item&&editor.commission===undefined&&!payerEditor);
  return <section id={tripId+"-account-start"} className="space-y-4">
    {uploads}
    {!account&&!commissionDesk&&<>{back}<h2 className="text-2xl font-bold">{tripLabel(summary)}</h2></>}
    {account&&section==="commission"&&account.commissionSummary}
    {account?.view==="summary" && !summary.archived_at && summary.status!=="cancelled" && <section className={accountStyles.dues} aria-label="Pagamentos a vencer">
      <header>
        <h4>Pagamentos a vencer</h4>
        <button type="button" onClick={()=>account.manage(tripId+"-panel-payments")}>Ver pagamentos →</button>
      </header>
      {pendingDates.slice(0,3).map(item=><button type="button" key={item.id} onClick={()=>account.manage("crm-payment-schedule-"+item.id)}>
        <time dateTime={item.due_on} data-urgent={item.due_on<=today}>
          {item.due_on<today?"Em atraso · ":item.due_on===today?"Hoje · ":item.due_on===addDays(today,1)?"Amanhã · ":""}
          {formatFinanceDate(item.due_on)}
        </time>
        <span>{item.label}</span>
        <strong>{formatMoney(item.amount_remaining,currency)}</strong>
        <ChevronRight size={16} aria-hidden="true"/>
      </button>)}
      {pendingDates.length>3&&<p><button type="button" className="underline" onClick={()=>account.manage("crm-payment-schedule-"+tripId)}>Ver os {pendingDates.length} pagamentos pendentes</button></p>}
      {unscheduledBalance>0?<p>{formatMoney(unscheduledBalance,currency)} sem prazo marcado.</p>:!pendingDates.length&&<p>{isSettled?"Sem pagamentos em falta.":"Sem prestações agendadas."}</p>}
    </section>}
    <div hidden={!!account&&account.view!=="payments"&&account.view!=="commission"} className="space-y-3">
      <div hidden={section!=="payments"||!directEditor}>{account&&directEditor&&inlineEditor}</div>
      {error&&!inlineEditor&&<p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {section==="payments" && scheduleFocus?.id && !pendingDates.some(item=>item.id===scheduleFocus.id) &&
        <p role="status">{detail.schedule.some(item=>item.id===scheduleFocus.id)
          ? "Esta prestação já não tem saldo em falta." : "A prestação deste aviso já não está disponível."}</p>}
      {message&&<p role="status" className="text-sm text-orange-800">{message}</p>}
    </div>
    {visitedBilling&&account&&<div hidden={!billing} className="mb-5">
      <CrmBilling tripId={tripId} authorizedFetch={authorizedFetch} active={billing}
        detail={detail} manage={account.manage} onReload={reload} editing={busy||loading}/>
      {account.files}
    </div>}
    {!account?.dialog&&<div hidden={!!account&&account.view!=="payments"&&account.view!=="commission"} className="space-y-4">
    {!commissionDesk&&<div hidden={section==="commission"} className="space-y-5">
    <div hidden={!!account}><div className="grid gap-3 sm:grid-cols-3">
      <MoneyCard label="Total a cobrar ao cliente" value={formatMoney(summary.payable_total ?? summary.total_amount,currency)}/>
      <MoneyCard label="Já recebido após reembolsos" value={formatMoney(summary.customer_net,currency)}/>
      <MoneyCard label={summary.balance!==null&&summary.balance<0?"Recebido a mais":"Em falta"} value={formatMoney(summary.balance===null?null:Math.abs(summary.balance),currency)}/>
    </div>
    </div>
    {nextPayment && <p className="text-sm font-semibold">Próximo prazo · {formatFinanceDate(nextPayment.due_on)} · {formatMoney(nextPayment.amount_remaining,currency)} ainda por receber</p>}
    <div id={tripId+"-management"} tabIndex={-1} className="flex flex-wrap gap-2">
      {currency==="EUR" && section==="payments" && !summary.archived_at && <button type="button" className={account||detail.commission ? secondary : primary} disabled={busy} aria-expanded={account?undefined:editor?.type==="commission"} onClick={account?.reviewCommission??(()=>setEditor(editor?.type==="commission"?null:{type:"commission"}))}>{editor?.type==="commission"?"Fechar calculadora":detail.commission?"Rever custo e comissão":"Definir custo e comissão"}</button>}
      <button className={summary.total_amount===null && currency!=="EUR" ? primary : secondary} disabled={busy} onClick={()=>setEditor({type:"total"})}>{summary.total_amount===null?"Definir total da reserva":"Editar total da reserva"}</button>
      {!account&&<button className={primary} disabled={busy||summary.total_amount===null} onClick={()=>setEditor({type:"receipt"})}>Registar pagamento</button>}
      {account&&<button type="button" className={secondary} onClick={()=>account.manage(tripId+"-receipts")}>Ver movimentos</button>}
      {account&&detail.schedule.length>0&&<button type="button" className={secondary} onClick={()=>account.manage("crm-payment-schedule-"+tripId)}>Ver prestações</button>}
      {onBackToReservation && <button type="button" className={secondary} disabled={busy} onClick={onBackToReservation}>Voltar ao acompanhamento</button>}
      {canSchedule && <button type="button" className={secondary} disabled={busy} onClick={()=>setEditor({type:"schedule"})}>Agendar pagamento</button>}
    </div>
    {section==="payments" && detail.commission && <p className="text-sm">Custo net da reserva · <strong>{formatMoney(tripPrices(detail.commission.inputs).netPrice,currency)}</strong> · Comissão prevista da reserva · <strong>{formatMoney(summary.commission_expected,currency)}</strong></p>}
    {section==="payments" && calculator}
    {!account&&directEditor&&inlineEditor}
    <div id={tripId+"-allocation"} tabIndex={-1}>
    <PaymentSplit key={tripId} onSettings={settings=>setDetail(current=>current?{...current,split_settings:settings}:current)} detail={detail} authorizedFetch={authorizedFetch} busy={busy||loading} onRefresh={reload} activePayer={payerEditor} paymentEditor={travelerEditor}
      scheduleRemainder={canSchedule && unscheduledReservation > 0 ? {
        balance:unscheduledReservation, earliest:latestPendingDate,
        save:due_on=>mutate("schedule_save",{label:"Pagamento",amount:remainingPlanAmount,due_on}),
      } : undefined} onPay={(payerId,openingBalanceCents)=>{
      if(busy||summary.archived_at||summary.status==="cancelled")return;
      setError("");
      setEditor(current=>current?.type==="receipt"&&current.payerId===payerId?null:{type:"receipt",payerId,openingBalanceCents});
    }}/></div>
    <details className={panel}><summary className="cursor-pointer font-semibold">Ver detalhe do total a cobrar</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <MoneyCard label="Reserva" value={formatMoney(summary.total_amount,currency)}/>
        <MoneyCard label="Descontos aplicados" value={formatMoney(summary.applied_discount ?? 0,currency)}/>
        {insuranceSales > 0 && <MoneyCard label="Seguros adicionais" value={formatMoney(insuranceSales,currency)}/>}
        <MoneyCard label="Prestações em atraso" value={formatMoney(summary.overdue_amount,currency)} warning={summary.overdue_amount>0}/>
      </div>
    </details>
    <details className={panel}><summary className="cursor-pointer font-semibold">Valor devido à agência · {formatMoney(agencyPayable === null || (insuranceSales > 0 && summary.insurance_agency == null) ? null : roundEuro(agencyPayable + (summary.insurance_agency ?? 0)),currency)}</summary>
      <p className="mt-3 text-sm">Reserva após desconto de participante · {formatMoney(agencyPayable,currency)}</p>
      {insuranceSales > 0 && <p className="text-sm">Seguros · {formatMoney(summary.insurance_agency ?? null,currency)}</p>}
    </details>
    <CrmTripDiscounts detail={detail} busy={busy}
      onSave={values => mutate("discount_save", values)}
      onReverse={id => {
        if(window.confirm("Anular o desconto? O saldo será recalculado. Os pagamentos e prestações já corrigidos mantêm a correção.")) {
          void mutate("discount_reverse",{id}).catch(()=>{});
        }
      }}/>

    {detail.schedule.length>0 && <section id={"crm-payment-schedule-" + tripId} tabIndex={-1} className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-lg font-bold">Pagamentos agendados</h3>
          <p className="text-sm text-slate-500">{isSettled?"Pagamentos liquidados.":"Os pagamentos abatem às prestações por ordem de vencimento."}</p>
          {unscheduledBalance>0&&<p className="mt-1 text-sm text-orange-800">Saldo em falta: {formatMoney(summary.balance,currency)}. Com prestação marcada: {formatMoney(scheduledBalance,currency)}. Sem prestação: {formatMoney(unscheduledBalance,currency)}.</p>}
          {insuranceSales > 0 && <p className="mt-1 text-sm text-slate-500">Os seguros entram no saldo do cliente. O plano de prestações aplica-se à reserva.</p>}</div>
      </div>
      <ul className="mt-4 divide-y divide-slate-200">
        {detail.schedule.map(item=>{
          const payable=item.amount_after_discount ?? item.amount;
          const settled=item.amount_remaining===0;
          const overdue=!settled&&item.due_on<today;
          return <li key={item.id} id={"crm-payment-schedule-" + item.id} tabIndex={-1} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div><p className="font-semibold">{item.label} · {formatMoney(payable,currency)}</p>
              {payable<item.amount && <p className="text-sm text-slate-600">Desconto aplicado · {formatMoney(roundEuro(item.amount-payable),currency)}</p>}
              <p className={"text-sm "+(overdue?"text-red-700":"text-slate-500")}>{formatFinanceDate(item.due_on)} · {payable===0?"Coberta por desconto":settled?"Paga":overdue?"Em atraso":item.due_on<=soon?"A vencer":"Por pagar"}{!settled?" · "+formatMoney(item.amount_remaining,currency)+" em falta":""}</p></div>
            <div className="flex gap-2"><button className={secondary} disabled={busy} onClick={()=>setEditor({type:"schedule",item})}>Editar</button><button className={secondary} disabled={busy} onClick={()=>remove("schedule_delete",item.id)}>Remover</button></div>
            {editor?.type==="schedule" && editor.item?.id===item.id && inlineEditor}
          </li>;
        })}
      </ul>
    </section>}
    </div>}
    {commissionReview&&<section hidden={section==="payments"} className={panel+" space-y-4"+(section==="payments"?" hidden":"")}>
      <div className="flex flex-wrap justify-between gap-3">
        <div><h3 className="text-lg font-bold">Comissão da viagem</h3>
          <p className="text-sm text-slate-500">{currency==="EUR"?"Usa a calculadora para guardar a estimativa nesta viagem.":"A calculadora está disponível para viagens em euros."}</p></div>
        {currency==="EUR"&&<button className={primary} disabled={busy} onClick={()=>setEditor(editor?.type==="commission"?null:{type:"commission"})}>{editor?.type==="commission"?"Fechar calculadora":detail.commission?"Rever cálculo":"Abrir calculadora"}</button>}
      </div>
      {summary.status!=="completed"&&<p>Previsão para conferência com a GupiTravel após a conclusão da viagem.</p>}
      <CrmCommissionReview authorizedFetch={authorizedFetch} detail={detail} today={today} busy={busy} onSave={mutate} onServices={onOpenServices}/>
      {detail.commission && <p className="text-sm font-semibold">Preço net da viagem · {formatMoney(tripPrices(detail.commission.inputs).netPrice,currency)}</p>}
      {suggestEstimate && editor?.type!=="commission" && <div className="rounded-xl border border-slate-200 p-4">
        <p className="font-semibold">Comissão total sugerida · {formatMoney(initialValues.commission,currency)}</p>
        <p className="mt-1 text-sm">12% de {formatMoney(summary.total_amount,currency)} · {people} {people===1?"viajante":"viajantes"} · {formatMoney(initialValues.travelerPrice,currency)} por pessoa</p>
        <p className="mb-3 text-sm text-slate-600">Se também viajas ou queres ceder comissão, abre a calculadora antes de guardar.</p>
        <button type="button" className={secondary} disabled={busy} onClick={()=>void mutate("commission_save",{inputs:initialValues,apply_to_total:false}).catch(()=>{})}>Guardar estimativa</button>
      </div>}
      {section!=="payments" && calculator}

      {stale&&<p role="status" className="text-sm text-orange-800">O total ou o número de viajantes mudou depois do cálculo. Revê os dados da comissão.</p>}
      <p className="text-sm text-slate-600">Último recebimento · {lastCommissionReceipt ? formatFinanceDate(lastCommissionReceipt) : "Sem recebimentos registados"}</p>
      {Boolean(summary.commission_discount) && <p className="text-sm text-slate-600">
        Descontos a clientes deduzidos da comissão prevista · {formatMoney(summary.commission_discount ?? 0,currency)}
      </p>}


      {detail.commission && detail.commission.rules_version !== commissionRulesVersion && <p className="text-sm text-amber-800">A comissão guardada foi calculada com a fórmula anterior. Abre a calculadora e guarda o cálculo revisto para atualizar a estimativa.</p>}
      {detail.commission&&<button className={secondary} disabled={busy} onClick={()=>remove("commission_clear")}>Remover cálculo guardado</button>}
    </section>}
    {receiptGroups.filter(({commission})=>commission?!account&&commissionDesk?.mode!=="review":!commissionDesk).map(({commission,items})=><section key={String(commission)} tabIndex={-1} id={commission?undefined:tripId+"-receipts"} hidden={!!section && commission!==(section==="commission")} className={panel}>
      {(!commissionDesk||!editor)&&<div className="flex flex-wrap justify-between gap-3">
        {commissionDesk?<p className="self-center text-sm">Recebida · <strong>{formatMoney(summary.commission_net,currency)}</strong>
          {summary.commission_to_receive!=null&&<> · {summary.commission_to_receive<0?"Recebido a mais":"Por receber"} · <strong>{formatMoney(Math.abs(summary.commission_to_receive),currency)}</strong></>}</p>:
        <h3 className="text-lg font-bold">{commission?"Movimentos de comissão":"Pagamentos e reembolsos do cliente"}</h3>}
        {(!commissionDesk||availableCommission)&&<button className={secondary} disabled={busy||(commission&&!availableCommission)||(!commission&&summary.total_amount===null)} onClick={()=>setEditor({type:"receipt",commission})}>{commission?"Registar recebimento":"Adicionar movimento"}</button>}
      </div>}
      {editor?.type==="receipt" && !editor.item && editor.commission===commission && inlineEditor}
      {(!commissionDesk||!editor)&&(items.length===0?<p className="mt-3 text-sm text-slate-500">Sem movimentos registados.</p>:<ul className="mt-3 divide-y divide-slate-200">
        {items.map(item=>{
          const file=detail.files.find(entry=>entry.id===item.document_id);
          return <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-semibold">{receiptKinds[item.kind]} · {formatMoney(item.amount,currency)}</p>
              <p className="text-sm text-slate-500">{formatFinanceDate(item.paid_on)} · {receiptMethods[item.method]} · Confirmado por {receiptParties[item.received_by]}{item.reference?" · "+item.reference:""}</p>
              {item.payer_id && <p className="text-sm">{item.kind==="customer_refund"?"Reembolsado a":"Pago por"} · {detail.traveler_names?.[item.payer_id] || (item.payer_id.startsWith("guest-") ? "Viajante sem ficha "+item.payer_id.slice(6) : "Cliente associado")}</p>}
              {item.notes&&<p className="whitespace-pre-wrap text-sm">{item.notes}</p>}
              {file&&<CrmStoredDocument className="text-sm text-orange-800 underline" id={file.drive_file_id} authorizedFetch={authorizedFetch}>Abrir comprovativo ↗</CrmStoredDocument>}
            </div>
            {commission ? <span className="text-xs text-slate-600">Corrige através de um novo movimento ou estorno.</span> :
              <div className="flex gap-2"><button className={secondary} disabled={busy} onClick={()=>setEditor({type:"receipt",item})}>Editar</button><button className={secondary} disabled={busy} onClick={()=>remove("receipt_delete",item.id)}>Remover</button></div>}
            {editor?.type==="receipt" && editor.item?.id===item.id && inlineEditor}
          </li>;
        })}
      </ul>)}
    </section>)}
    {(!account||section!=="commission")&&!summary.archived_at&&<details className={panel} open={!commissionDesk}>
      <summary className="cursor-pointer font-semibold">Comprovativos</summary>
      <p className="text-sm text-slate-500">Carrega um comprovativo e seleciona-o no movimento.</p>
      <CrmDriveDocuments authorizedFetch={authorizedFetch} tripId={tripId} title={summary.destination||"Viagem"} onUploaded={()=>void reload()}/>
    </details>}
    </div>}
  </section>;
}

export default function CrmPayments({authorizedFetch,tripId,theme,onOpen,onChanged,onOpenTrip,onReceipt}:{
  onReceipt?:(id:string)=>void;
  authorizedFetch:AuthorizedFetch;tripId:string;theme:"light"|"dark";onOpen:(id:string)=>void;
  onChanged:()=>Promise<void>;onOpenTrip:(id:string)=>void;
}) {
  return tripId?<FinanceTrip key={tripId} authorizedFetch={authorizedFetch} tripId={tripId} theme={theme}
    onBack={()=>onOpen("")} onOpenTrip={()=>onOpenTrip(tripId)} onChanged={onChanged}/>:
    <FinanceOverview onReceipt={onReceipt} authorizedFetch={authorizedFetch} onOpen={onOpen}/>;
}
