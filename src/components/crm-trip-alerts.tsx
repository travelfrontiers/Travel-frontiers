import { useEffect, useState } from "react";
import {tripNextAction,type TripQuickAction} from "@/lib/crm-trip-next-action";
import { formatFinanceDate, type FinanceSummary } from "@/lib/crm-finance";
import { officeSecondary, type AuthorizedFetch } from "@/lib/crm-office-types";
import type { TripAlert } from "@/lib/crm-trip-alerts";

export default function CrmTripAlerts({ onQuick,finance,active, tripId, today, localAlerts, authorizedFetch, returned, onReview, onFollowUp, flowAction }: {
  onQuick:(action:TripQuickAction)=>void; finance?:FinanceSummary; flowAction: string; returned: boolean; onReview: () => void; onFollowUp: () => void;
  active: boolean; tripId: string; today: string; localAlerts: TripAlert[];
  authorizedFetch: AuthorizedFetch;
}) {
  const [remote, setRemote] = useState<TripAlert[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void authorizedFetch("/api/crm/trip-alerts?trip_id=" + encodeURIComponent(tripId), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("alert load");
        const result = await response.json();
        if (!controller.signal.aborted) { setRemote(result.alerts); setError(false); }
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [active, tripId, today, authorizedFetch, retry]);

  const alerts = [...localAlerts, ...remote ?? []].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  // Instalments have a dedicated list. Keep the next operational task in sight too.
  const operational=alerts.filter(a=>a.kind!=="Partida"&&a.kind!=="Regresso"&&a.kind!=="Prestação");
  const action=tripNextAction(today,finance,operational);
  const next=action?.alert ?? tripNextAction(today,undefined,operational)?.alert;
  const other=alerts.filter(alert=>alert!==next&&alert.kind!=="Prestação");
  return <section aria-labelledby="trip-alerts-heading" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2">
    <h4 id="trip-alerts-heading" className="text-sm font-bold text-orange-800">{action?.due&&next?"Próximas ações":"Próxima ação"}</h4>
    {action?.due&&<button className={officeSecondary+" min-h-10"} onClick={()=>onQuick(action)}>{action.label}</button>}
    {next ? <button className={officeSecondary + " min-h-10"} onClick={() => onQuick({alert:next,label:next.title})}>{next.kind} · {next.title} · {formatFinanceDate(next.date)}</button>
      : !action && remote && !error && <button className={officeSecondary + " min-h-10"} onClick={returned ? onFollowUp : onReview}>{returned ? "Rever acompanhamento pós-viagem" : flowAction}</button>}
    {error && <p role="status" className="text-sm text-red-700">Não foi possível carregar as prestações e as propostas.{" "}
      <button type="button" className="underline" onClick={() => { setError(false); setRetry(attempt => attempt + 1); }}>Tentar novamente</button></p>}
    {!remote && !error && active && <p role="status" className="text-sm text-slate-600">A carregar prestações e propostas…</p>}
    {remote && !action && !alerts.length && !error && <p className="text-xs text-slate-600">Sem outros alertas próximos.</p>}
    {other.length>0 && <details className="w-full"><summary className="cursor-pointer text-sm">Outras pendências e datas</summary><ul className="space-y-2">{other.map(alert => <li key={alert.kind + alert.id}>
      <button type="button" onClick={() => onQuick({alert,label:alert.title})}
        className={officeSecondary + " flex min-h-11 w-full flex-wrap justify-between gap-x-3 gap-y-1 rounded-xl text-left"}>
        <span>{alert.kind} · {alert.title}</span>
        <span className={alert.date < today ? "text-red-700" : "text-slate-600"}>{formatFinanceDate(alert.date)}</span>
      </button>
    </li>)}</ul></details>}
  </section>;
}
