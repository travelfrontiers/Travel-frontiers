"use client";

import {roundEuro} from "@/lib/commission";
import { useState } from "react";
import { ArrowUpRight, ChevronRight, TrendingUp } from "lucide-react";
import { businessMonths, businessRange, summarizeBusiness, type BusinessData, type BusinessPeriod } from "@/lib/crm-business";
import { hasPendingBalance, formatFinanceDate, formatMoney, type FinanceSummary } from "@/lib/crm-finance";

type Props = {
  today: string;
  finance: FinanceSummary[];
  data: BusinessData | null;
  loading: boolean;
  onOpen: (id: string) => void;
  onCommissions: () => void;
  onRetry: () => void;
};

const monthName = new Intl.DateTimeFormat("pt-PT", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (month: string) => monthName.format(new Date(month + "-01T12:00:00Z"));
const periods: { key: BusinessPeriod; label: string }[] = [
  { key: "month", label: "Este mês" },
  { key: "previous", label: "Mês anterior" },
  { key: "year", label: "Este ano" },
  { key: "all", label: "Desde o início" },
  { key: "history", label: "Histórico completo" },
];
const zero = () => formatMoney(0, "EUR");

function Amount({ values, missing = 0 }: { values: Map<string, number> | null; missing?: number }) {
  if (!values || (!values.size && missing)) return <>—</>;
  if (!values.size) return <>{zero()}</>;
  return <>{[...values].sort(([a],[b]) => a.localeCompare(b)).map(([currency, cents]) =>
    <span key={currency} className="block">{formatMoney(cents / 100, currency)}</span>)}</>;
}

export default function CrmBusinessOverview({ today, finance, data, loading, onOpen, onCommissions, onRetry }: Props) {
  const [period, setPeriod] = useState<BusinessPeriod>("month");
  const [expanded, setExpanded] = useState(false);
  const [currentMonth, previousMonth] = businessMonths(today);
  const range = businessRange(period, today);
  const label = period === "all" ? "Desde setembro de 2026" : period === "history" ? "Todo o histórico registado"
    : period === "year" ? today.slice(0, 4)
    : monthLabel(period === "previous" ? previousMonth : currentMonth);
  const summary = data ? summarizeBusiness(finance, data, range) : null;
  const priorToDate = data && period === "month"
    ? summarizeBusiness(finance, data, {from: previousMonth + "-01", through: previousMonth + today.slice(7)}) : null;
  const sold = summary?.sold ?? [];
  const customerBalances = new Map<string,number>();
  for (const row of finance) if(hasPendingBalance(row)){
    customerBalances.set(row.currency,(customerBalances.get(row.currency)??0)+Math.max(0,row.balance??0));
  }
  for(const [currency,value] of customerBalances)customerBalances.set(currency,Math.round(roundEuro(value)*100));
  const count = sold.length;
  const countText = count === 1 ? "1 reserva confirmada" : count + " reservas confirmadas";

  return <section aria-labelledby="crm-business-heading" className="mb-4 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
    <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 id="crm-business-heading" className="flex items-center gap-2 text-base font-bold"><TrendingUp aria-hidden="true" className="size-5 text-orange-800"/> Negócio</h3>
        <p className="mt-1 text-xs capitalize text-slate-500">{label}</p>
      </div>
      <div aria-label="Período" role="group" className="grid w-full grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-auto sm:grid-cols-4">
        {periods.map(option => <button key={option.key} type="button" aria-pressed={period === option.key}
          onClick={() => {setPeriod(option.key);setExpanded(false);}}
          className={"min-h-9 rounded-lg px-2.5 text-xs font-semibold " + (period === option.key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:bg-white")}>
          {option.label}
        </button>)}
      </div>
    </header>
    {!summary ? <p role="status" className="text-sm text-slate-600">{loading ? "A carregar o painel de negócio…" : <>Não foi possível carregar os indicadores. <button type="button" className="font-semibold underline" onClick={onRetry}>Tentar novamente</button></>}</p> :
      <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          <div className="min-w-0 rounded-xl bg-orange-50 p-2.5 sm:p-3">
            <p className="text-xs font-semibold">Vendas confirmadas</p>
            <p className="mt-1 break-words text-lg font-bold tabular-nums sm:text-xl"><Amount values={summary.sales} missing={summary.missingAmounts}/></p>
            <p className="mt-1 text-xs text-slate-600">{countText}{summary.missingAmounts ? " · " + summary.missingAmounts + " sem valor" : ""}</p>
          </div>
          <div className="min-w-0 rounded-xl bg-slate-50 p-2.5 sm:p-3">
            <p className="text-xs font-semibold">Comissão prevista</p>
            <p className="mt-1 break-words text-lg font-bold tabular-nums sm:text-xl"><Amount values={summary.expected} missing={summary.missingCommissions}/></p>
            <p className="mt-1 text-xs text-slate-600">Confirmada ou estimada{summary.missingCommissions ? " · " + summary.missingCommissions + " por calcular" : ""}</p>
          </div>
          <div className="min-w-0 rounded-xl bg-slate-50 p-2.5 sm:p-3">
            <p className="text-xs font-semibold">Comissão recebida</p>
            <p className="mt-1 break-words text-lg font-bold tabular-nums sm:text-xl"><Amount values={summary.received}/></p>
            <p className="mt-1 text-xs text-slate-600">{summary.received ? "Recebimentos do período, líquidos de devoluções" : "Movimentos indisponíveis"}</p>
            {summary.undatedInsurance.size>0 && <p className="text-xs text-amber-800">Seguros recebidos sem data (fora do total) · <Amount values={summary.undatedInsurance}/></p>}
          </div>
          <div className="min-w-0 rounded-xl bg-slate-50 p-2.5 sm:p-3">
            <p className="text-xs font-semibold">Pagamentos pendentes</p>
            <p className="mt-1 break-words text-lg font-bold tabular-nums sm:text-xl"><Amount values={customerBalances}/></p>
            <p className="mt-1 text-xs text-slate-600">Clientes · saldo atual</p>
          </div>
          <button type="button" onClick={onCommissions} className="min-w-0 rounded-xl bg-slate-50 p-2.5 text-left hover:bg-slate-100 sm:p-3">
            <span className="flex items-start justify-between gap-1 text-xs font-semibold">Comissão por receber <ArrowUpRight aria-hidden="true" className="size-3 shrink-0"/></span>
            <span className="mt-1 block break-words text-lg font-bold tabular-nums sm:text-xl"><Amount values={summary.pending.result} missing={summary.pending.unknown}/></span>
            <span className="mt-1 block text-xs text-slate-600">Viagens concluídas e não arquivadas{summary.pending.unknown ? " · Parcial" : ""}</span>
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 text-xs">
          <p className="text-slate-600">{priorToDate
            ? <>Ao mesmo dia no mês anterior: {priorToDate.sold.length} {priorToDate.sold.length === 1 ? "reserva" : "reservas"}{priorToDate.sales.size > 0 && " · " + [...priorToDate.sales].sort().map(([currency,cents]) => formatMoney(cents / 100, currency)).join(" / ")}{priorToDate.missingAmounts > 0 && " · total parcial"}.</>
            : "Vendas por data da confirmação no CRM."}</p>
          {count > 0 && <button type="button" aria-expanded={expanded} aria-controls="crm-business-sales" onClick={() => setExpanded(!expanded)} className="min-h-8 font-semibold underline">
            {expanded ? "Ocultar reservas" : "Ver reservas confirmadas"}
          </button>}
        </div>
        {summary.undated > 0 && <p className="mt-1 text-xs text-slate-500">Não inclui {summary.undated} {summary.undated === 1 ? "reserva sem data de confirmação no histórico" : "reservas sem data de confirmação no histórico"}.</p>}
        {expanded && <ul id="crm-business-sales" className="mt-2 divide-y divide-slate-200 border-t border-slate-200">
          {sold.map(row => <li key={row.trip_id}><button type="button" onClick={() => onOpen(row.trip_id)} className="flex w-full items-center gap-2 px-1 py-2.5 text-left hover:bg-slate-50">
            <span className="min-w-0 flex-1"><strong className="block break-words text-sm">{row.destination || "Viagem"}</strong>
              <span className="block break-words text-xs text-slate-500">{row.reference ? row.reference + " · " : ""}{formatFinanceDate(data!.confirmedOn[row.trip_id])}</span></span>
            <strong className="shrink-0 text-sm tabular-nums">{formatMoney(row.payable_total ?? row.total_amount,row.currency)}</strong>
            <ChevronRight className="size-4 shrink-0 text-slate-500" aria-hidden="true"/>
          </button></li>)}
        </ul>}
      </>}
  </section>;
}
