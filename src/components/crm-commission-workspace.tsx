import type { ReactNode } from "react";
import { commissionProducts, commissionTotals, outstanding, formatMoney, type FinanceSummary } from "@/lib/crm-finance";
import { officeInput, officeSecondary } from "@/lib/crm-office-types";
import type { TripListItem } from "./crm-trip-list";

const tabs = [
  ["all", "Todas"], ["pending", "Por receber"], ["received", "Recebidas"],
] as const;
export type CommissionView = typeof tabs[number][0];
export type CommissionSort = "confirmation" | "departure" | "destination";

export function hasOpenCommission(finance: FinanceSummary) {
  return Number(finance.commission_to_receive) > 0 ||
    (finance.commission_has_discrepancy === true && finance.commission_state !== "settled");
}

export default function CrmCommissionWorkspace({ items, onOpenInsurance, tab, onTab, sort, onSort, query, onQuery, filters, status, onRetry, onOpen }: {
  items: TripListItem[]; onOpenInsurance?: (id: string) => void; tab: CommissionView; onTab: (tab: CommissionView) => void;
  sort: CommissionSort; onSort: (sort: CommissionSort) => void;
  query: string; onQuery: (query: string) => void; filters: ReactNode;
  status: "loading" | "ready" | "error"; onRetry: () => void; onOpen: (id: string) => void;
}) {
  const ordered = [...items].sort((first, second) =>
    (sort === "confirmation" ? (second.finance?.commission_confirmed_on ?? "").localeCompare(first.finance?.commission_confirmed_on ?? "") :
      sort === "departure" ? (first.finance?.departure_date ?? "9999").localeCompare(second.finance?.departure_date ?? "9999") : 0) ||
    first.destination.localeCompare(second.destination, "pt-PT"));
  const rows = ordered.flatMap(item => item.finance && item.finance.status !== "cancelled"
    ? commissionProducts(item.finance).map(product => ({item,product})) : []);
  const totals = commissionTotals(rows.map(row => row.product));
  const visible = rows.filter(({product}) => tab === "all" ||
    (tab === "pending" ? Number(outstanding(product)) > 0 : product.received > 0));
  return <section aria-labelledby="crm-commissions-heading" className="min-w-0 space-y-5">
    <header>
      <h2 id="crm-commissions-heading" className="text-2xl font-bold">Comissões</h2>
      <p className="mt-1 text-sm text-slate-600">Acompanha as comissões por viagem, da previsão à regularização.</p>
    </header>
    {status === "ready" && [...totals.entries()].sort(([first], [second]) => first.localeCompare(second)).map(([currency, total]) =>
      <dl key={currency} aria-label={`Resumo de comissões em ${currency}`} className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {([
          ["Comissão total", total.amount],
          ["Recebida", total.received], ["Por receber", total.remaining],
        ] as const).map(([label, amount]) => <div key={label} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
          <dt className="text-sm font-medium text-slate-600">{label}</dt>
          <dd className="mt-2 break-words text-lg font-bold tabular-nums sm:text-2xl">{amount === null ? "—" : formatMoney(amount / 100, currency)}</dd>
        </div>)}
      </dl>)}
    <nav aria-label="Vistas de comissões" className="flex gap-4 overflow-x-auto border-b border-slate-200">
      {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id}
        onClick={() => onTab(id)} className={`min-h-11 shrink-0 border-b-2 px-1 text-sm font-semibold ${tab === id ? "border-orange-800 text-orange-800" : "border-transparent text-slate-600"}`}>
        {label}
      </button>)}
    </nav>
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-end gap-3">
        <label className="w-full text-sm sm:max-w-sm">Pesquisar comissão
          <input type="search" className={officeInput} placeholder="Cliente, destino, operador ou localizador"
            value={query} onChange={event => onQuery(event.currentTarget.value)} />
        </label>
      </div>
      <details className="rounded-xl border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer font-semibold">Filtros</summary>
        <div className="mt-3 space-y-3">
          {filters}
          <label className="block max-w-xs text-sm">Ordenar comissões
            <select className={officeInput} value={sort} onChange={event => onSort(event.currentTarget.value as CommissionSort)}>
              <option value="confirmation">Confirmação mais recente</option>
              <option value="departure">Data de partida</option>
              <option value="destination">Destino</option>
            </select>
          </label>
        </div>
      </details>
    </div>
    {status === "loading" && <p role="status" className="text-sm text-slate-600">A carregar comissões…</p>}
    {status === "error" && <div role="alert" className="text-sm text-slate-600">Dados financeiros indisponíveis.{" "}
      <button type="button" className={officeSecondary} onClick={onRetry}>Tentar novamente</button></div>}
    {status === "ready" && (visible.length ? <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
      {visible.map(({item,product}) => <li key={item.id + ":" + product.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div><strong>{item.destination} · {product.label}</strong><p className="text-sm">{item.client} · {item.reference}</p></div>
        <dl className="flex flex-wrap gap-5 text-sm">{([["Comissão",product.amount],["Recebida",product.received],["Por receber",outstanding(product)]] as const).map(([label,value]) =>
          <div key={label}><dt>{label}</dt><dd className="font-semibold">{value == null ? "—" : formatMoney(value,product.currency)}</dd></div>)}</dl>
        <button type="button" className={officeSecondary} onClick={() => product.id === "reservation" ? onOpen(item.id) : (onOpenInsurance ?? onOpen)(item.id)}>Abrir</button>
      </li>)}
    </ul> : <p className="text-sm">Sem comissões nesta vista.</p>)}
  </section>;
}
