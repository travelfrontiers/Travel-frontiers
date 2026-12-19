import { useState, useRef } from "react";
import { ArrowUpRight, X, CalendarDays, Wallet } from "lucide-react";
import { formatMoney } from "@/lib/crm-finance";
import { itineraryWorkspaceUrl } from "@/lib/itinerary-workspace";
import type { TripListItem } from "./crm-trip-list";
import type { TripQuickAction } from "@/lib/crm-trip-next-action";
import type { ReservationAction, TripTab } from "./crm-trip-tabs";
import styles from "./crm-studio-tool.module.css";

export default function CrmReservationIndex({
  items,
  open,
  shortcut,
  quick,
  invoice,
  account,
}: {
  account: (id:string)=>React.ReactNode;
  items: TripListItem[];
  open: (id: string, tab?: TripTab) => void;
  shortcut: (id: string, action: ReservationAction) => void;
  quick: (id: string, action: TripQuickAction) => void;
  invoice: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [id, select] = useState("");
  const current = items.find((item) => item.id === id);
  const money = (t: TripListItem, n?: number | null) =>
    n == null ? "—" : formatMoney(n, t.currency);
  const actions = (t: TripListItem) => (
    <div className={styles.actions}>
      {t.canPay && (
        <button type="button" onClick={() => shortcut(t.id, "receipt")}>
          Registar pagamento
        </button>
      )}
      {t.editable && (
        <button type="button" onClick={() => invoice(t.id)}>
          Adicionar fatura
        </button>
      )}
      {t.editable && Number(t.finance?.customer_net) > 0 && (
        <a href={itineraryWorkspaceUrl({ type: "trip", id: t.id })}>
          Abrir roteiro
        </a>
      )}
    </div>
  );
  return (
    <>
      <ul className={styles.rows} aria-label="Reservas">
        {items.map((t) => (
          <li key={t.id}>
            <div className={styles.booking}>
              <div>
                <small>
                  {t.reference} · {t.status}
                </small>
                <button
                  data-return-trip={t.id}
                  className={styles.name}
                  onClick={() => open(t.id)}
                >
                  {t.destination}
                </button>
                <small>{t.client}</small>
              </div>
              <div>
                <small>
                  <CalendarDays size={14} /> Datas
                </small>
                {t.dates}
              </div>
              <button
                className="text-left"
                onClick={() => open(t.id, "payments")}
              >
                <small>
                  <Wallet size={14} /> Saldo do cliente
                </small>
                <strong>{money(t, t.finance?.balance)}</strong>
              </button>
              <button
                className={styles.outline}
                aria-haspopup="dialog"
                onClick={() => {
                  select(t.id);
                  dialog.current?.showModal();
                }}
              >
                Resumo rápido
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              {t.next && (
                <button
                  className={styles.next}
                  onClick={() => t.next && quick(t.id, t.next)}
                >
                  {t.next.label} <ArrowUpRight size={14} />
                </button>
              )}
              {actions(t)}
            </div>
          </li>
        ))}
        {!items.length && <li>Sem viagens para estes filtros.</li>}
      </ul>
      <dialog
        className={styles.quick}
        ref={dialog}
        aria-label="Resumo da reserva"
        onClose={() => select("")}
      >
        <button
          type="button"
          aria-label="Fechar resumo"
          className="float-right p-2"
          onClick={() => dialog.current?.close()}
        >
          <X size={20} />
        </button>
        {current ? (
          <>
            <small>
              {current.reference} · {current.status}
            </small>
            <h2>{current.destination}</h2>
            <p>{current.client}</p>
            <dl className="my-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                ["Datas", current.dates],
                ["Operador", current.operator],
                ["Localizadores", current.flightLocators || "—"],
                ["Total", money(current, current.total)],
                ["Recebido", money(current, current.finance?.customer_net)],
                ["Saldo", money(current, current.finance?.balance)],
                [
                  "Comissão prevista",
                  money(current, current.finance?.commission_expected),
                ],
                [
                  "Comissão recebida",
                  money(current, current.finance?.commission_net),
                ],
                [
                  "Por receber",
                  money(current, current.finance?.commission_to_receive),
                ],
              ].map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {actions(current)}
            {account(current.id)}
            <div className={styles.actions}>
              <button onClick={() => open(id)}>Ver ficha completa</button>
              <button onClick={() => shortcut(id, "ocr")}>
                Importar por OCR
              </button>
              <button onClick={() => open(id, "commission")}>Comissão</button>
            </div>
          </>
        ) : (
          <p>Reserva indisponível</p>
        )}
      </dialog>
    </>
  );
}
