import { useRef, useState, type ReactNode } from "react";
import {
  LayoutDashboard,
  Users,
  Plane,
  BedDouble,
  ScanLine,
  ShieldCheck,
  Wallet,
  ReceiptText,
  Coins,
  Files,
  ListChecks,
  Mail,
  MessageSquareHeart,
  History,
  LayoutGrid,
  X,
  Plus,
} from "lucide-react";
import styles from "./crm-trip-tabs.module.css";

const groups = [
  [
    ["summary", "Resumo", LayoutDashboard],
    ["travelers", "Viajantes", Users],
    ["documents", "Documentos", Files],
  ],
  [
    ["services", "Serviços e OCR", ScanLine],
    ["flights", "Voos", Plane],
    ["hotels", "Hotéis", BedDouble],
    ["insurance", "Seguros", ShieldCheck],
  ],
  [
    ["payments", "Pagamentos", Wallet],
    ["billing", "Faturação", ReceiptText],
    ["commission", "Comissão", Coins],
  ],
  [
    ["communications", "Emails e roteiro", Mail],
    ["tasks", "Tarefas", ListChecks],
    ["posttrip", "Pós-viagem", MessageSquareHeart],
    ["history", "Histórico", History],
  ],
] as const;
type Entry = (typeof groups)[number][number];
export type TripTab = Entry[0];
export type TripFinanceTab = Extract<TripTab, "payments" | "commission">;
const sections: Entry[] = groups.flat();
const primary: TripTab[] = ["summary", "payments", "services", "documents"];
const short: Partial<Record<TripTab, string>> = {
  payments: "Valores",
  services: "Serviços",
  documents: "Docs",
};
export type ReservationAction = "receipt" | "ocr" | "documents";

export function TripShortcuts({
  onAction,
  label,
  canPay,
}: {
  onAction: (action: ReservationAction) => void;
  label: string;
  canPay: boolean;
}) {
  return (
    <div className={styles.shortcuts} role="group" aria-label={"Atalhos · " + label}>
      {canPay && (
        <button
          type="button"
          onClick={() => onAction("receipt")}
          aria-label={"Registar pagamento · " + label}
        >
          <Plus size={14} />
          Pagamento
        </button>
      )}
      <button type="button" onClick={() => onAction("ocr")} aria-label={"Importar por OCR · " + label}>
        <ScanLine size={15} />
        OCR
      </button>
      <button type="button" onClick={() => onAction("documents")} aria-label={"Documentos · " + label}>
        <Files size={15} />
        Docs
      </button>
    </div>
  );
}

export function CrmTripTabs({
  id,
  active,
  onChange,
  counts,
  label,
}: {
  id: string;
  active: TripTab;
  onChange: (tab: TripTab) => void;
  counts: Partial<Record<TripTab, number>>;
  label: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const current = sections.find(([key]) => key === active)!;
  function link([key, title, Icon]: Entry, compact = false) {
    return (
      <button
        type="button"
        key={key}
        data-primary={primary.includes(key)}
        aria-label={title}
        aria-controls={id + "-panel-" + key}
        aria-current={active === key ? "page" : undefined}
        onClick={() => {
          setExpanded(false);
          onChange(key);
        }}
      >
        <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
        <span>{compact ? (short[key] ?? title) : title}</span>
        {!compact && counts[key] != null && <small aria-hidden="true">{counts[key]}</small>}
      </button>
    );
  }
  return (
    <nav
      className={styles.navigation}
      aria-label="Navegação da viagem"
      onKeyDown={(event) => {
        if (expanded && event.key === "Escape") {
          event.preventDefault();
          setExpanded(false);
          toggle.current?.focus();
        }
      }}
    >
      <div className={styles.mobile}>
        {primary.map((key) =>
          link(
            sections.find(([tab]) => tab === key)!,
            true,
          ),
        )}
        <button
          ref={toggle}
          type="button"
          aria-expanded={expanded}
          aria-controls={id + "-all"}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <X size={17} /> : <LayoutGrid size={17} />}
          <span>{expanded ? "Fechar" : "Todas"}</span>
        </button>
      </div>
      <div className={styles.identity}>
        <b>{label}</b>
        <span>{current[1]}</span>
      </div>
      <div className={styles.links} id={id + "-all"} data-expanded={expanded}>
        {groups.map((group) => (
          <div key={group[0][0]}>{group.map((entry) => link(entry))}</div>
        ))}
      </div>
    </nav>
  );
}

// Keep mounted editors alive when switching sections of the same trip.
export function CrmTripPanel({
  id,
  tab,
  active,
  children,
  pinned,
}: {
  id: string;
  tab: TripTab;
  active: TripTab;
  children: ReactNode;
  pinned?: ReactNode;
}) {
  const [visited, setVisited] = useState(active === tab || tab === "summary");
  if (active === tab && !visited) setVisited(true);
  return (
    <section
      className={styles.panel}
      tabIndex={-1}
      id={id + "-panel-" + tab}
      aria-label={sections.find(([key]) => key === tab)?.[1]}
      hidden={active !== tab}
    >
      {pinned}
      {visited || active === tab || tab === "summary" ? children : null}
    </section>
  );
}
