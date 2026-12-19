import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, Plus, History, ClipboardCheck } from "lucide-react";
import {
  type FinanceSummary,
  commissionTotals,
  commissionProducts,
  formatMoney,
} from "@/lib/crm-finance";
import type { AuthorizedFetch } from "@/lib/crm-office-types";
import { FinanceTrip } from "./crm-payments";
import styles from "./crm-commission.module.css";

const titles = {
  receipt: "Registar recebimento",
  history: "Movimentos de comissão",
  review: "Rever comissão",
  insurance: "Comissões de seguros",
};
export type CommissionMode = keyof typeof titles;
export type CommissionRequest = { id: string; mode: CommissionMode };

export function CommissionActions({
  finance,
  open,
  insurance = false,
}: {
  finance: FinanceSummary;
  open: (request: CommissionRequest) => void;
  insurance?: boolean;
}) {
  const launch = (mode: CommissionMode) => open({ id: finance.trip_id, mode });
  const completed = finance.status === "completed" && !finance.archived_at;
  return (
    <div className={styles.actions}>
      {completed && (
        <button
          type="button"
          className={styles.receive}
          onClick={() => launch("receipt")}
        >
          <Plus size={16} />
          Registar recebimento
        </button>
      )}
      <button type="button" onClick={() => launch("history")}>
        <History size={15} />
        Ver movimentos
      </button>
      {!finance.archived_at && (
        <button type="button" onClick={() => launch("review")}>
          <ClipboardCheck size={15} />
          Rever comissão
        </button>
      )}
      {insurance && !finance.archived_at && (
        <button type="button" onClick={() => launch("insurance")}>
          Seguros
        </button>
      )}
    </div>
  );
}

export function TripCommissionSummary({
  finance,
  open,
  insurance,
}: {
  finance?: FinanceSummary;
  open: (request: CommissionRequest) => void;
  insurance: boolean;
}) {
  if (!finance) return <p role="status">Comissão indisponível.</p>;
  const completed = finance.status === "completed";
  return (
    <section className={styles.summary} aria-label="Resumo da comissão">
      <h4>Comissão da viagem</h4>
      {[...commissionTotals(commissionProducts(finance))].map(
        ([currency, t]) => (
          <dl key={currency}>
            {(
              [
                ["Total", t.amount],
                ["Recebida", t.received],
                [completed ? "Por receber" : "Previsão em aberto", t.remaining],
              ] as const
            ).map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  {value == null ? "—" : formatMoney(value / 100, currency)}
                </dd>
              </div>
            ))}
          </dl>
        ),
      )}
      {finance.status === "cancelled" ? (
        <p>Viagem cancelada.</p>
      ) : (
        <>
          {!completed && (
            <p>
              O recebimento fica disponível quando a viagem estiver concluída.
            </p>
          )}
          <CommissionActions
            finance={finance}
            open={open}
            insurance={insurance}
          />
        </>
      )}
    </section>
  );
}

export default function CrmCommissionDialog({
  request,
  destination,
  reference,
  client,
  onClose,
  theme,
  authorizedFetch,
  onChanged,
  onServices,
  insurance,
}: {
  request: CommissionRequest;
  destination: string;
  reference: string;
  client: string;
  onClose: () => void;
  theme: "light" | "dark";
  authorizedFetch: AuthorizedFetch;
  onChanged: () => Promise<void>;
  onServices: () => void;
  insurance?: (onSaved: () => Promise<void>) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [dirtyForm, setDirtyForm] = useState<HTMLFormElement | null>(null);
  const [mode, setMode] = useState(request.mode);
  async function saved() {
    setDirtyForm(null);
    if (mode === "receipt") setMode("history");
    await onChanged();
  }
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function dismiss(after?: () => void) {
    if (busy) return;
    if (
      dirtyForm?.isConnected &&
      !window.confirm("Fechar sem guardar as alterações à comissão?")
    )
      return;
    onClose();
    after?.();
  }
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="commission-heading"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onChangeCapture={(e) => {
        const form = (e.target as HTMLElement).closest("form");
        if (form) setDirtyForm(form);
      }}
    >
      <header>
        <div>
          <small>Comissões · {reference || destination}</small>
          <h2 id="commission-heading">{titles[mode]}</h2>
          <p>{[destination, client].filter(Boolean).join(" · ")}</p>
        </div>
        <button
          type="button"
          disabled={busy}
          aria-label="Fechar comissões"
          onClick={() => dismiss()}
        >
          <X size={21} />
        </button>
      </header>
      <div className={styles.content}>
        {mode === "insurance" ? (
          insurance?.(saved)
        ) : (
          <FinanceTrip
            tripId={request.id}
            section="commission"
            authorizedFetch={authorizedFetch}
            theme={theme}
            commissionDesk={{
              mode,
              close: () => dismiss(),
              setBusy,
            }}
            onChanged={saved}
            onOpenServices={() => dismiss(onServices)}
          />
        )}
      </div>
    </dialog>
  );
}
