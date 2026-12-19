import {
  CommissionActions,
  type CommissionRequest,
} from "./crm-commission-dialog";
import styles from "./crm-commission.module.css";
import type { ReactNode } from "react";
import {
  commissionProducts,
  commissionTotals,
  outstanding,
  formatMoney,
  type FinanceSummary,
} from "@/lib/crm-finance";
import { officeInput, officeSecondary } from "@/lib/crm-office-types";
import type { TripListItem } from "./crm-trip-list";

const tabs = [
  ["all", "Todas"],
  ["forecast", "Previstas"],
  ["pending", "Por receber"],
  ["received", "Recebidas"],
] as const;
export type CommissionView = (typeof tabs)[number][0];
export type CommissionSort = "confirmation" | "departure" | "destination";

export function hasOpenCommission(finance: FinanceSummary) {
  return (
    finance.status === "completed" &&
    commissionProducts(finance).some(
      (product) => Number(outstanding(product)) > 0,
    )
  );
}

export default function CrmCommissionWorkspace({
  items,
  tab,
  onTab,
  sort,
  onSort,
  query,
  onQuery,
  filters,
  status,
  onRetry,
  onOpen,
  hasInsurance,
}: {
  items: TripListItem[];
  hasInsurance: (id: string) => boolean;
  tab: CommissionView;
  onTab: (tab: CommissionView) => void;
  sort: CommissionSort;
  onSort: (sort: CommissionSort) => void;
  query: string;
  onQuery: (query: string) => void;
  filters: ReactNode;
  status: "loading" | "ready" | "error";
  onRetry: () => void;
  onOpen: (request: CommissionRequest) => void;
}) {
  const ordered = [...items].sort(
    (first, second) =>
      (sort === "confirmation"
        ? (second.finance?.commission_confirmed_on ?? "").localeCompare(
            first.finance?.commission_confirmed_on ?? "",
          )
        : sort === "departure"
          ? (first.finance?.departure_date ?? "9999").localeCompare(
              second.finance?.departure_date ?? "9999",
            )
          : 0) || first.destination.localeCompare(second.destination, "pt-PT"),
  );
  const trips = ordered.flatMap((item) => {
    if (!item.finance || item.finance.status === "cancelled") return [];
    const products = commissionProducts(item.finance);
    return [{ item, products, amounts: [...commissionTotals(products)] }];
  });

  const visible = trips.filter(
    ({ item, amounts }) =>
      tab === "all" ||
      (tab === "forecast" && item.finance?.status !== "completed") ||
      (tab !== "forecast" &&
        amounts.some(([, total]) =>
          tab === "pending"
            ? item.finance?.status === "completed" &&
              (Number(total.remaining) > 0 ||
                item.finance.commission_has_discrepancy)
            : total.received > 0,
        )),
  );
  const totals = commissionTotals(visible.flatMap((t) => t.products));
  const pending = commissionTotals(
    visible
      .filter((t) => t.item.finance?.status === "completed")
      .flatMap((t) => t.products),
  );
  const columns = ["Comissão total", "Recebida", "Por receber"] as const;
  return (
    <section
      aria-labelledby="crm-commissions-heading"
      className="min-w-0 space-y-5"
    >
      <header>
        <h2 id="crm-commissions-heading" className="text-2xl font-bold">
          Comissões
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          As viagens confirmadas ou em curso passam a concluídas no dia seguinte ao regresso.
          Regista o recebimento quando a GupiTravel pagar.
        </p>
      </header>
      {status === "ready" &&
        [...totals.entries()]
          .sort(([first], [second]) => first.localeCompare(second))
          .map(([currency, total]) => (
            <dl
              key={currency}
              aria-label={`Resumo de comissões em ${currency}`}
              className="grid grid-cols-2 gap-3 md:grid-cols-3"
            >
              {(
                [
                  ["Comissão total", total.amount],
                  ["Recebida", total.received],
                  [
                    "Por receber · concluídas",
                    pending.has(currency)
                      ? pending.get(currency)!.remaining
                      : 0,
                  ],
                ] as const
              ).map(([label, amount]) => (
                <div
                  key={label}
                  className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5"
                >
                  <dt className="text-sm font-medium text-slate-600">
                    {label}
                  </dt>
                  <dd className="mt-2 break-words text-lg font-bold tabular-nums sm:text-2xl">
                    {amount === null
                      ? "—"
                      : formatMoney(amount / 100, currency)}
                  </dd>
                </div>
              ))}
            </dl>
          ))}
      <nav
        aria-label="Vistas de comissões"
        className="flex gap-4 overflow-x-auto border-b border-slate-200"
      >
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => onTab(id)}
            className={`min-h-11 shrink-0 border-b-2 px-1 text-sm font-semibold ${tab === id ? "border-orange-800 text-orange-800" : "border-transparent text-slate-600"}`}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <strong className="text-sm">
            {visible.length} {visible.length === 1 ? "reserva" : "reservas"}
          </strong>
          <label className="w-full text-sm sm:max-w-sm">
            <span className="sr-only">Pesquisar comissão</span>
            <input
              type="search"
              className={officeInput}
              placeholder="Cliente, destino, operador ou localizador"
              value={query}
              onChange={(event) => onQuery(event.currentTarget.value)}
            />
          </label>
        </div>
        <details className="rounded-xl border border-slate-200 bg-white p-3">
          <summary className="cursor-pointer font-semibold">Filtros</summary>
          <div className="mt-3 space-y-3">
            {filters}
            <label className="block max-w-xs text-sm">
              Ordenar comissões
              <select
                className={officeInput}
                value={sort}
                onChange={(event) =>
                  onSort(event.currentTarget.value as CommissionSort)
                }
              >
                <option value="confirmation">Confirmação mais recente</option>
                <option value="departure">Data de partida</option>
                <option value="destination">Destino</option>
              </select>
            </label>
          </div>
        </details>
      </div>
      {status === "loading" && (
        <p role="status" className="text-sm text-slate-600">
          A carregar comissões…
        </p>
      )}
      {status === "error" && (
        <div role="alert" className="text-sm text-slate-600">
          Dados financeiros indisponíveis.{" "}
          <button type="button" className={officeSecondary} onClick={onRetry}>
            Tentar novamente
          </button>
        </div>
      )}
      {status === "ready" &&
        (visible.length ? (
          <div className={styles.rows}>
            <div aria-hidden="true" className={styles.legend}>
              <span>Viagem</span>
              {columns.map((label) => (
                <span key={label} className="text-right">
                  {label}
                </span>
              ))}
            </div>
            <ul>
              {visible.map(({ item, amounts }) => (
                <li
                  key={item.id}
                  className={styles.row}
                  aria-label={[item.reference, item.destination]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  <div className="min-w-0 break-words">
                    <button
                      className="text-left font-semibold hover:underline"
                      onClick={() =>
                        onOpen({
                          id: item.id,
                          mode: item.finance?.archived_at
                            ? "history"
                            : "review",
                        })
                      }
                    >
                      {item.destination}
                    </button>
                    <small>
                      {item.finance?.status !== "completed"
                        ? "Prevista · aguarda conclusão"
                        : item.finance.commission_has_discrepancy
                          ? "Rever diferença com GupiTravel"
                          : hasOpenCommission(item.finance)
                            ? "Por receber"
                            : "Concluída"}
                    </small>
                    {item.finance?.commission_confirmed != null && (
                      <p className="text-xs">
                        Reserva · prevista{" "}
                        {formatMoney(
                          item.finance.commission_expected,
                          item.finance.currency,
                        )}{" "}
                        · confirmada{" "}
                        {formatMoney(
                          item.finance.commission_confirmed,
                          item.finance.currency,
                        )}
                      </p>
                    )}
                    <p className="text-sm">
                      {[item.reference, item.client]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>

                  {(["amount", "received", "remaining"] as const).map(
                    (key, index) => (
                      <div key={key} className={styles.value}>
                        <span>{columns[index]}</span>
                        {amounts.map(([currency, total]) => (
                          <div key={currency} className="tabular-nums">
                            {key === "remaining" &&
                            item.finance?.status !== "completed"
                              ? "—"
                              : total[key] == null
                                ? "—"
                                : formatMoney(total[key] / 100, currency)}
                          </div>
                        ))}
                      </div>
                    ),
                  )}
                  {item.finance && (
                    <CommissionActions
                      finance={item.finance}
                      insurance={hasInsurance(item.id)}
                      open={onOpen}
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm">Sem comissões nesta vista.</p>
        ))}
    </section>
  );
}
