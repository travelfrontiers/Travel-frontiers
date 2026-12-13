import CrmStoredDocument from "./crm-stored-document";
import type {AuthorizedFetch} from "@/lib/crm-office-types";
import { useState, type FormEvent } from "react";
import { commissionProducts, commissionTotals, commissionStates, formatFinanceDate, formatMoney, type FinanceDetail } from "@/lib/crm-finance";
import { officeButton as primary, officeInput as input, officeSecondary as secondary } from "@/lib/crm-office-types";

export default function CrmCommissionReview({detail,today,busy,onSave,onServices,authorizedFetch}:{
  authorizedFetch:AuthorizedFetch;
  detail:FinanceDetail;today:string;busy:boolean;
  onSave:(action:string,data:Record<string,unknown>)=>Promise<void>;onServices?:()=>void;
}) {
  const [editing,setEditing]=useState<"commission_confirm"|"commission_settle"|"commission_manual_save"|null>(null);
  const {summary,files,reviews=[]}=detail;
  const state=summary.commission_state ?? (summary.commission_expected == null ? "uncalculated" : "awaiting");
  const settlement=editing==="commission_settle";
  const manual=editing==="commission_manual_save";
  const isCorrection=summary.commission_confirmed != null && !settlement;
  const products = commissionProducts(summary);
  const totals = commissionTotals(products);
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    try {
      await onSave(editing,Object.fromEntries(new FormData(event.currentTarget)));
      setEditing(null);
    } catch { /* FinanceTrip displays the failed mutation. */ }
  }
  return <section className="space-y-3" aria-label="Reconciliação da comissão">
    {[...totals].map(([currency,total]) => <dl key={currency} className="grid grid-cols-2 gap-2 lg:grid-cols-3">
      {([["Comissão total", total.amount], ["Recebida", total.received], [summary.status==="completed"?"Por receber":"Previsão em aberto", total.remaining]] as const).map(([label,value])=><div key={label} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
        <dt className="text-sm text-slate-600">{label}</dt><dd className="mt-1 break-words font-semibold">{value==null?"—":formatMoney(value / 100,currency)}</dd>
      </div>)}
    </dl>)}
    <details open className="rounded-xl border border-slate-200 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Detalhe por produto</summary>
      <ul className="divide-y">{products.map(product => <li key={product.id} className="flex justify-between gap-3 py-2"><span>{product.label}</span><strong>{formatMoney(product.amount,product.currency)}</strong></li>)}</ul>
      <p>Reserva · {summary.status==="completed"?commissionStates[state]:"Previsão"} · Prevista {formatMoney(summary.commission_expected,summary.currency)} · Confirmada {formatMoney(summary.commission_confirmed ?? null,summary.currency)}</p>
    </details>
    {summary.commission_has_discrepancy && state !== "settled" && <p className="text-sm">A confirmação da reserva difere da previsão em {formatMoney(Math.abs(summary.commission_discrepancy ?? 0),summary.currency)}.</p>}
    {detail.manual_commission && <div className="rounded-xl border border-slate-200 p-3 text-sm">
      <p className="font-semibold">Comissão prevista definida manualmente · {formatMoney(detail.manual_commission.amount,summary.currency)} antes dos descontos a clientes</p>
      <p className="mt-1 whitespace-pre-wrap">{detail.manual_commission.notes}</p>
    </div>}
    {summary.commission_to_receive != null && summary.commission_to_receive < 0 &&
      <p className="text-sm text-amber-800">Recebido acima do confirmado em {formatMoney(-summary.commission_to_receive,summary.currency)}.</p>}
    <div className="flex flex-wrap gap-2">
      {!summary.archived_at && <button type="button" className={secondary} disabled={busy}
        onClick={()=>setEditing(manual?null:"commission_manual_save")}>Ajustar comissão da reserva</button>}
      {!summary.archived_at && detail.manual_commission && <button type="button" className={secondary} disabled={busy}
        onClick={()=>{if(window.confirm("Retirar o valor manual e voltar a usar a estimativa da calculadora?"))void onSave("commission_manual_clear",{}).catch(()=>{});}}>Retirar valor manual</button>}
      {summary.status==="completed" && !summary.archived_at && <button type="button" className={primary} disabled={busy}
        onClick={()=>setEditing(editing==="commission_confirm"?null:"commission_confirm")}>{summary.commission_confirmed == null ? "Confirmar comissão da reserva" : "Corrigir confirmação da reserva"}</button>}
      {summary.status==="completed" && !summary.archived_at && summary.commission_to_receive===0 && state!=="settled" && <button type="button" className={secondary} disabled={busy}
        onClick={()=>setEditing(settlement?null:"commission_settle")}>Regularizar com comprovativo</button>}
      {onServices && <button type="button" className={secondary} onClick={onServices}>Ver valores por serviço</button>}
    </div>
    {editing && <form key={editing} onSubmit={save} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
      <h5 className="font-semibold sm:col-span-2">{manual?"Comissão prevista manual":settlement?"Regularização de comissão":"Confirmação da agência"}</h5>
      {!settlement && <label className="text-sm">{manual?"Valor previsto antes dos descontos a clientes":"Montante confirmado"} ({summary.currency})
        <input type="number" name="amount" min="0" max="9999999999.99" step="0.01" className={input} required defaultValue={manual?(detail.manual_commission?.amount ?? detail.commission?.result.netCommission ?? ""):summary.commission_confirmed ?? summary.commission_expected ?? ""}/></label>}
      {manual && <p className="text-sm text-slate-600">Este valor passa a ser usado na comissão prevista da viagem. Os descontos a clientes marcados para reduzir a comissão continuam a ser deduzidos. Podes retirar o valor manual para voltar à calculadora.</p>}
      {!manual && <>
      <label className="text-sm">Data<input type="date" name="effective_on" className={input} required defaultValue={today} max={today}/></label>
      <label className="text-sm">Referência<input name="reference" maxLength={160} className={input} required/></label>
      <label className="text-sm">Comprovativo associado<select className={input} name="document_id" required={settlement} defaultValue="">
        <option value="">{settlement?"Escolhe um comprovativo":"Sem ficheiro associado"}</option>
        {files.map(file=><option key={file.id} value={file.id}>{file.file_name}</option>)}
      </select>{settlement && !files.length && <span className="text-slate-600">Adiciona o comprovativo em Documentos.</span>}</label>
      </>}
      <label className="text-sm sm:col-span-2">{manual||settlement||isCorrection?"Motivo":"Notas"}
        <textarea name="notes" maxLength={2000} rows={2} className={input} required={manual||settlement||isCorrection} defaultValue={manual?detail.manual_commission?.notes:undefined}/></label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" className={primary} disabled={busy}>{busy?"A guardar…":"Guardar registo"}</button>
        <button type="button" className={secondary} disabled={busy} onClick={()=>setEditing(null)}>Cancelar</button>
      </div>
    </form>}
    <details className="rounded-xl border border-slate-200 p-3">
      <summary className="cursor-pointer text-sm font-semibold">Histórico de confirmações e regularizações</summary>
      {reviews.length ? <ol className="mt-3 divide-y divide-slate-200">{reviews.map(review=><li key={review.id} className="space-y-1 py-3 text-sm">
        <p className="font-semibold">{review.kind==="confirmation"?"Confirmação da agência":"Regularização"} · {formatMoney(review.amount,review.currency)}</p>
        <p>{formatFinanceDate(review.effective_on)} · {review.reference}</p>
        {review.notes && <p className="whitespace-pre-wrap">{review.notes}</p>}
        {review.document && <CrmStoredDocument className="text-orange-800 underline" id={review.document.drive_file_id} authorizedFetch={authorizedFetch}>{review.document.file_name} ↗</CrmStoredDocument>}
      </li>)}</ol> : <p className="mt-2 text-sm text-slate-600">Sem confirmações ou regularizações registadas.</p>}
    </details>
  </section>;
}
