import { TripShortcuts, type ReservationAction, type TripTab } from "./crm-trip-tabs";
import { commissionStates, formatFinanceDate, formatMoney, type FinanceSummary } from "@/lib/crm-finance";
import type { TripQuickAction } from "@/lib/crm-trip-next-action";
import { officeSecondary } from "@/lib/crm-office-types";

export type TripListItem = {
  id: string;
  destination: string;
  client: string;
  dates: string;
  operator: string;
  reference: string;
  flightLocators: string;
  canPay?: boolean;
  editable?: boolean;
  status: string;
  currency: string;
  total: number | null;
  gross: number | null;
  net: number | null;
  finance?: FinanceSummary;
  next?: TripQuickAction;
};
export type TripListMode = "trips" | "commissions";

export default function CrmTripList({
  items,
  mode,
  onOpen,
  onShortcut,
  onQuickAction,
}: {
  items: TripListItem[];
  mode: TripListMode;
  onOpen: (id: string, tab?: TripTab) => void;
  onShortcut?: (id: string, action: ReservationAction) => void;
  onQuickAction?: (id: string, action: TripQuickAction) => void;
}) {
  const getValues = (item: TripListItem) => {
    const money = (value: number | null | undefined) =>
      value == null ? "—" : formatMoney(value, item.currency);
    const commission = [
      ["Prevista", money(item.finance?.commission_expected)],
      ["Confirmada", money(item.finance?.commission_confirmed)],
      ["Recebida", money(item.finance?.commission_net)],
      ["Por receber", money(item.finance?.commission_to_receive)],
    ];
    return mode === "commissions"
      ? [
          ...commission,
          ["Divergência (estimativa − confirmação)", money(item.finance?.commission_discrepancy)],
        ]
      : [
          ["Valor bruto", money(item.gross)],
          ["Valor net", item.net == null ? "Por calcular" : money(item.net)],
          ["Total da reserva", money(item.total)],
          ["Saldo do cliente", money(item.finance?.balance)],
          ...commission,
        ];
  };
  const status = (item: TripListItem) => {
    if (mode !== "commissions" || !item.finance?.commission_state) return item.status;
    const state = item.finance.commission_state;
    const discrepancy = item.finance.commission_has_discrepancy && state !== "settled";
    const tone = discrepancy
      ? "bg-amber-100 text-amber-800"
      : ["received", "settled"].includes(state)
        ? "bg-emerald-100 text-emerald-800"
        : "bg-slate-50 text-slate-700";
    return (
      <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>
        {commissionStates[state]}
        {discrepancy ? " · Divergência" : ""}
      </span>
    );
  };
  const figures = (item: TripListItem, start: number, end: number, tab: TripTab) => {
    const values = getValues(item)
      .slice(start, end)
      .map(([label, value]) => (
        <span key={label} className="flex flex-wrap items-baseline justify-between gap-x-2 py-0.5">
          <span className="text-xs text-slate-600">{label}</span>
          <span className="font-semibold tabular-nums">{value}</span>
        </span>
      ));
    return (
      <button
        type="button"
        onClick={() => onOpen(item.id, tab)}
        className="block w-full rounded-lg px-2 py-1 text-left text-sm hover:bg-slate-50"
      >
        <span className="sr-only">
          {tab === "payments" ? "Pagamentos" : "Comissão"} · {item.destination}
        </span>
        {values}
      </button>
    );
  };
  const open = (item: TripListItem) => (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        data-return-trip={item.id}
        onClick={() => onOpen(item.id)}
        aria-label={`Abrir ${mode === "commissions" ? "comissão" : "viagem"}: ${item.destination}`}
        className={officeSecondary + " min-h-11 whitespace-nowrap"}
      >
        Abrir
      </button>
      {mode === "trips" && item.next && onQuickAction && (
        <button
          type="button"
          className="min-h-11 rounded-lg border border-orange-200 bg-orange-50 px-3 text-left text-xs font-semibold text-orange-900"
          onClick={() => onQuickAction(item.id, item.next!)}
        >
          {item.next.label}
        </button>
      )}
      {mode === "trips" && onShortcut && (
        <TripShortcuts
          onAction={(action) => onShortcut(item.id, action)}
          label={item.reference || item.destination}
          canPay={!!item.canPay}
        />
      )}
    </div>
  );
  if (!items.length)
    return (
      <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
        Sem viagens para estes filtros.
      </p>
    );
  return (
    <ul data-trip-scroll className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
      {items.map((item) => (
        <li
          key={item.id}
          className="grid min-w-0 items-center gap-2 p-3 sm:grid-cols-2 lg:grid-cols-[1.25fr_1fr_1fr_1.1fr] lg:gap-4"
        >
          <div className="min-w-0 break-words text-sm">
            <button
              type="button"
              className="block min-h-8 text-left text-base font-bold hover:underline"
              onClick={() => onOpen(item.id)}
            >
              {item.destination}
            </button>
            <p>{item.client}</p>
            <p className="text-xs text-slate-600">{item.dates}</p>
            <p className="text-xs text-slate-600">
              {[item.operator, item.reference].filter(Boolean).join(" · ")}
            </p>
            {mode === "trips" && item.flightLocators && (
              <button
                type="button"
                className="min-h-8 text-left text-xs font-semibold underline"
                onClick={() => onOpen(item.id, "flights")}
              >
                PNR · {item.flightLocators}
              </button>
            )}
            <p className="mt-1 text-xs font-semibold">{status(item)}</p>
            {mode === "commissions" && item.finance?.commission_confirmed_on && (
              <p className="text-xs">
                Confirmada em {formatFinanceDate(item.finance.commission_confirmed_on)}
              </p>
            )}
          </div>
          {mode === "trips" && (
            <div className="min-w-0">
              <h4 className="px-2 text-xs font-bold">Reserva ↗</h4>
              {figures(item, 0, 4, "payments")}
            </div>
          )}
          <div className="min-w-0">
            <h4 className="px-2 text-xs font-bold">Comissão ↗</h4>
            {figures(item, mode === "trips" ? 4 : 0, 9, "commission")}
          </div>
          {open(item)}
        </li>
      ))}
    </ul>
  );
}
