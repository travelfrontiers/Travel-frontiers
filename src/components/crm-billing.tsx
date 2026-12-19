"use client";
import { scheduleCrmRead } from "./crm-read";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "./crm-account.module.css";
import {
  customerReceipt,
  travelers,
  payableCents,
  validQuotas,
} from "@/lib/crm-payment-split";
import {
  Copy,
  CalendarDays,
  ArrowDownLeft,
  Plus,
  RefreshCw,
} from "lucide-react";
import { parseBillingCents, type BillingData } from "@/lib/crm-billing";
import {
  formatMoney,
  formatFinanceDate,
  receiptMethods,
  type FinanceDetail,
} from "@/lib/crm-finance";
import { officeButton, type AuthorizedFetch } from "@/lib/crm-office-types";

const billingValue = (cents: number | null) =>
  cents === null ? "0" : (cents / 100).toFixed(2).replace(".", ",");
const mustConfirm = (saved: number | null, draft: string | undefined) =>
  saved === null || parseBillingCents(draft ?? billingValue(saved)) !== saved;

type Props = {
  authorizedFetch: AuthorizedFetch;
  tripId: string;
  active: boolean;
  detail: FinanceDetail;
  editing: boolean;
  manage: (id: string) => void;
  onSchedule?: () => void;
  onPay: (id: string, balance: number | null) => void;
  onReload: () => Promise<void>;
};
export default function CrmBilling({
  authorizedFetch,
  tripId,
  active,
  detail,
  editing,
  manage,
  onSchedule,
  onPay,
  onReload,
}: Props) {
  const [data, setData] = useState<BillingData | null>(null);
  const [entered, setEntered] = useState<Record<string, string>>({});
  const draft = Object.fromEntries(
    (data?.rows ?? []).map((r) => [
      r.id,
      entered[r.id] ?? billingValue(r.invoiced),
    ]),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const url =
    "/api/crm/finance?billing=1&trip_id=" + encodeURIComponent(tripId);
  const apply = useCallback((value: BillingData) => {
    setData(value);
    setEntered({});
  }, []);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      setMessage("");
      try {
        const r = await authorizedFetch(url, { signal });
        const result = await r.json();
        if (!r.ok)
          throw new Error(
            result.error || "Não foi possível carregar a faturação.",
          );
        if (!signal?.aborted) setData(result as BillingData);
      } catch (cause) {
        if (!signal?.aborted) {
          setData(null);
          setError(
            cause instanceof Error
              ? cause.message
              : "Não foi possível carregar a faturação.",
          );
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [authorizedFetch, url],
  );
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const cancel = scheduleCrmRead(() => load(controller.signal));
    return () => {
      cancel();
      controller.abort();
    };
  }, [active, load, detail.summary.version, detail.split_settings?.revision]);
  const changes =
    data?.rows.filter((r) => mustConfirm(r.invoiced, draft[r.id])) ?? [];
  async function save(e: FormEvent) {
    e.preventDefault();
    if (
      !data ||
      data.archived ||
      !synced ||
      loading ||
      saving ||
      !changes.length
    )
      return;
    const entries = changes.map(
      (r) =>
        [
          r.id,
          parseBillingCents(draft[r.id] ?? billingValue(r.invoiced)),
        ] as const,
    );
    if (entries.some(([, c]) => c === null)) {
      setError("Revê o montante já faturado.");
      return;
    }
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const r = await authorizedFetch("/api/crm/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "billing_save",
          trip_id: tripId,
          expected_version: data.financeVersion,
          split_revision: data.splitRevision,
          revision: data.revision,
          amounts: Object.fromEntries(entries),
        }),
      });
      const result = await r.json();
      if (!r.ok) throw new Error(result.error || "Não foi possível guardar.");
      apply(result as BillingData);
      setMessage("Valores já faturados confirmados.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Não foi possível guardar.",
      );
    } finally {
      setSaving(false);
    }
  }
  async function copy() {
    if (!data?.text || changes.length || saving || loading) return;
    setMessage("");
    try {
      await navigator.clipboard.writeText(data.text);
      setMessage("Copiado. Cola no campo Descritivo da GupiTravel.");
    } catch {
      setMessage(
        "Não consegui copiar automaticamente. Seleciona o texto abaixo e copia-o.",
      );
    }
  }
  const ids = travelers(detail),
    settings = detail.split_settings;
  const synced =
    data?.financeVersion === detail.summary.version &&
    data?.splitRevision === settings?.revision &&
    data?.currency === detail.summary.currency;
  const quotas =
    synced &&
    settings &&
    validQuotas(settings.quotas, ids, payableCents(detail))
      ? settings.quotas
      : null;
  const currency = detail.summary.currency;
  const money = (n: number) => formatMoney(n / 100, currency);
  const receipts = detail.receipts
    .filter(customerReceipt)
    .sort((a, b) => b.paid_on.localeCompare(a.paid_on));
  const dates = detail.schedule
    .filter((i) => i.amount_remaining > 0)
    .sort((a, b) => a.due_on.localeCompare(b.due_on));
  const blocked =
    !!data &&
    (data.unassigned > 0 ||
      data.rows.some(
        (r) => r.pending === null || r.paid < 0 || (r.invoiced ?? 0) > r.paid,
      ));
  const locked = editing || loading || saving;
  return (
    <section className={styles.sheet} aria-label="Pagamentos e faturação">
      <header>
        <h3>Pagamentos e faturação</h3>
        <div>
          <button type="button" onClick={() => manage(tripId + "-allocation")}>
            Divisão por viajante
          </button>
          <button
            type="button"
            aria-label="Atualizar pagamentos e faturação"
            disabled={locked}
            onClick={() => {
              void onReload();
              void load();
            }}
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </header>
      {loading && <p role="status">A consultar faturação…</p>}
      {error && <p role="alert">{error}</p>}
      {data && !loading && (
        <>
          {data.archived && (
            <p>Viagem arquivada ou cancelada. Apenas para consulta.</p>
          )}
          {data.unassigned > 0 && (
            <p role="alert">
              {money(data.unassigned)} sem cliente identificado. Revê a divisão
              antes de faturar.
            </p>
          )}
          {!synced && (
            <p role="alert">
              Os valores foram atualizados. Atualiza a ficha para conferir os
              saldos.
            </p>
          )}
          {synced && !quotas && data.rows.length > 0 && (
            <p>
              Não há quotas válidas para este total. Consulta a divisão por
              viajante.
            </p>
          )}
          {!data.rows.length ? (
            <p>Sem clientes associados.</p>
          ) : (
            <form onSubmit={save}>
              <div className={styles.columns} aria-hidden="true">
                <span>Viajante</span>
                <span>Quota</span>
                <span>Pago</span>
                <span>Em falta</span>
                <span>Já faturado</span>
                <span>Por faturar</span>
                <span />
              </div>
              {data.rows.map((r) => {
                const quota = quotas?.[r.id];
                const balance =
                  quota == null || data.unassigned > 0 ? null : quota - r.paid;
                const changed = mustConfirm(r.invoiced, draft[r.id]);
                return (
                  <div
                    className={styles.row}
                    key={r.id}
                    role="group"
                    aria-label={r.name || "Cliente sem nome"}
                  >
                    <strong>
                      {r.name || "Cliente sem nome"}
                      {!r.hasTaxId && (r.pending ?? r.paid) > 0 && (
                        <small>Falta NIF</small>
                      )}
                      {(r.paid < 0 || (r.invoiced ?? 0) > r.paid) && (
                        <small>Rever valores</small>
                      )}
                    </strong>
                    <span data-label="Quota">
                      <span className="sr-only">Quota </span>
                      {quota == null ? "—" : money(quota)}
                    </span>
                    <span data-label="Pago">
                      <span className="sr-only">Pago </span>
                      {money(r.paid)}
                    </span>
                    <b data-label="Em falta">
                      <span className="sr-only">Em falta </span>
                      {balance == null
                        ? "—"
                        : balance === 0
                          ? "Liquidado"
                          : balance < 0
                            ? money(-balance) + " a mais"
                            : money(balance)}
                    </b>
                    <label data-label="Já faturado">
                      <input
                        inputMode="decimal"
                        aria-label={
                          "Já faturado · " + r.name + " (" + currency + ")"
                        }
                        value={draft[r.id]}
                        disabled={saving || data.archived}
                        onChange={(e) => {
                          const value = e.currentTarget.value;
                          setEntered((prev) => ({ ...prev, [r.id]: value }));
                          setMessage("");
                        }}
                      />
                    </label>
                    <span data-label="Por faturar">
                      <span className="sr-only">Por faturar </span>
                      {changed || r.pending === null
                        ? "Confirmar"
                        : money(r.pending)}
                    </span>
                    {!data.archived &&
                      detail.summary.total_amount != null &&
                      settings &&
                      ids.includes(r.id) && (
                        <button
                          type="button"
                          aria-label={"Registar pagamento de " + r.name}
                          title={"Registar pagamento de " + r.name}
                          disabled={locked || !synced}
                          onClick={() => onPay(r.id, balance)}
                        >
                          <Plus size={16} />
                        </button>
                      )}
                  </div>
                );
              })}
              <footer>
                <div>
                  <span>Por faturar</span>{" "}
                  <strong>
                    {changes.length || blocked || !synced
                      ? "Por confirmar"
                      : money(data.total)}
                  </strong>
                </div>
                <div>
                  {changes.length > 0 && !data.archived && (
                    <button
                      type="submit"
                      className={officeButton}
                      disabled={saving || !synced}
                    >
                      {saving ? "A confirmar…" : "Confirmar valores"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      !data.text || !!changes.length || saving || !synced
                    }
                    onClick={() => void copy()}
                  >
                    <Copy size={14} />
                    Copiar para a GupiTravel
                  </button>
                </div>
              </footer>
              {!!changes.length && !data.archived && (
                <p>
                  Indica quanto já foi faturado. Se ainda não houve fatura,
                  confirma o valor 0.
                </p>
              )}
              {data.text && !changes.length && synced && (
                <details>
                  <summary>Ver descritivo da GupiTravel</summary>
                  <textarea
                    aria-label="Descritivo da GupiTravel"
                    readOnly
                    value={data.text}
                    rows={Math.min(10, data.text.split("\n").length + 1)}
                  />
                </details>
              )}
            </form>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      <div className={styles.history}>
        <section>
          <header>
            <h4>
              <ArrowDownLeft size={16} />
              Recebimentos
            </h4>
            <button type="button" onClick={() => manage(tripId + "-receipts")}>
              Ver movimentos
            </button>
          </header>
          {!receipts.length && <p>Sem movimentos.</p>}
          {receipts.slice(0, 3).map((r) => (
            <div key={r.id}>
              <time>{formatFinanceDate(r.paid_on)}</time>
              <span>
                {r.kind === "customer_refund"
                  ? "Reembolso"
                  : detail.traveler_names?.[r.payer_id ?? ""] ||
                    receiptMethods[r.method]}
              </span>
              <strong>
                {formatMoney(
                  r.kind === "customer_refund" ? -r.amount : r.amount,
                  currency,
                )}
              </strong>
            </div>
          ))}
        </section>
        <section>
          <header>
            <h4>
              <CalendarDays size={15} />A vencer
            </h4>
            {onSchedule && (
              <button type="button" disabled={locked} onClick={onSchedule}>
                + Agendar
              </button>
            )}
          </header>
          {!dates.length && <p>Sem prestações pendentes.</p>}
          {dates.slice(0, 3).map((d) => (
            <button
              type="button"
              key={d.id}
              onClick={() => manage("crm-payment-schedule-" + d.id)}
            >
              <time>{formatFinanceDate(d.due_on)}</time>
              <span>{d.label}</span>
              <strong>{formatMoney(d.amount_remaining, currency)}</strong>
            </button>
          ))}
          {dates.length > 3 && (
            <button
              type="button"
              onClick={() => manage("crm-payment-schedule-" + tripId)}
            >
              Ver todos os prazos
            </button>
          )}
        </section>
      </div>
    </section>
  );
}
