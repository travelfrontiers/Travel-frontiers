import { useEffect, useState } from "react";
import {tripNextAction} from "@/lib/crm-trip-next-action";
import { formatFinanceDate, type FinanceSummary } from "@/lib/crm-finance";
import { officeSecondary, type AuthorizedFetch, type OpenTarget } from "@/lib/crm-office-types";
import type { TripAlert } from "@/lib/crm-trip-alerts";

export default function CrmTripAlerts({ finance,active, tripId, today, localAlerts, authorizedFetch, onOpen, returned, onReview, onFollowUp, flowAction }: {
  finance?:FinanceSummary; flowAction: string; returned: boolean; onReview: () => void; onFollowUp: () => void;
  active: boolean; tripId: string; today: string; localAlerts: TripAlert[];
  authorizedFetch: AuthorizedFetch; onOpen: (target: OpenTarget) => void;
}) {
  const [remote, setRemote] = useState<TripAlert[] | null>(null);
  const [nextPayment, setNextPayment] = useState<{date:string;amount:string} | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void authorizedFetch("/api/crm/trip-alerts?trip_id=" + encodeURIComponent(tripId), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("alert load");
        const result = await response.json();
        if (!controller.signal.aborted) { setNextPayment(result.nextPayment); setRemote(result.alerts); setError(false); }
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [active, tripId, today, authorizedFetch, retry]);

  const alerts = [...localAlerts, ...remote ?? []].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  const action=tripNextAction(today,finance,alerts.filter(a=>a.kind!=="Partida"&&a.kind!=="Regresso"));
  const next=action?.alert;
  return <section aria-labelledby="trip-alerts-heading" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2">
    <h4 id="trip-alerts-heading" className="text-sm font-bold text-orange-800">Próxima ação</h4>
    {action&&!next?<button className={officeSecondary+" min-h-10"} onClick={()=>onOpen({type:"trip",id:tripId,finance:true})}>{action.label}</button>:next ? <button className={officeSecondary + " min-h-10"} onClick={() => onOpen(next.target)}>{next.kind} · {next.title} · {formatFinanceDate(next.date)}</button>
      : remote && !error && <button className={officeSecondary + " min-h-10"} onClick={returned ? onFollowUp : onReview}>{returned ? "Rever acompanhamento pós-viagem" : flowAction}</button>}
    {nextPayment && <button className="block min-h-11 text-sm underline" onClick={() => onOpen({type:"trip", id:tripId, finance:true})}>Próxima prestação · {nextPayment.amount} · {formatFinanceDate(nextPayment.date)}</button>}
    {error && <p role="status" className="text-sm text-red-700">Não foi possível carregar as prestações e as propostas.{" "}
      <button type="button" className="underline" onClick={() => { setError(false); setRetry(attempt => attempt + 1); }}>Tentar novamente</button></p>}
    {!remote && !error && active && <p role="status" className="text-sm text-slate-600">A carregar prestações e propostas…</p>}
    {remote && !action && !alerts.length && !error && <p className="text-xs text-slate-600">Sem outros alertas próximos.</p>}
    {alerts.some(alert => alert !== next) && <details className="w-full"><summary className="cursor-pointer text-sm">Outras pendências e datas</summary><ul className="space-y-2">{alerts.filter(alert => alert !== next).map(alert => <li key={alert.kind + alert.id}>
      <button type="button" onClick={() => onOpen(alert.target)}
        className={officeSecondary + " flex min-h-11 w-full flex-wrap justify-between gap-x-3 gap-y-1 rounded-xl text-left"}>
        <span>{alert.kind} · {alert.title}</span>
        <span className={alert.date < today ? "text-red-700" : "text-slate-600"}>{formatFinanceDate(alert.date)}</span>
      </button>
    </li>)}</ul></details>}
  </section>;
}
