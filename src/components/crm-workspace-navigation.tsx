import { useState, type ReactNode } from "react";
import {
  House,
  Inbox,
  Plane,
  Users,
  Wallet,
  Ellipsis,
  PanelLeft,
  ChevronDown,
} from "lucide-react";
import styles from "./crm-studio-tool.module.css";
const primary = [
  ["dashboard", "Início", House],
  ["pipeline", "Pedidos", Inbox],
  ["trips", "Viagens", Plane],
  ["clients", "Clientes", Users],
  ["payments", "Financeiro", Wallet],
] as const;
const tools = [
  ["calendar", "Calendário"],
  ["proposals", "Propostas"],
  ["email-templates", "Modelos de email"],
  ["activity", "Histórico"],
  ["templates", "Templates e checklists"],
  ["duplicates", "Duplicados"],
] as const;
export type CrmView =
  (typeof primary | typeof tools)[number][0] | "commissions";
export default function CrmWorkspaceNavigation({
  view,
  onNavigate,
  children,
}: {
  view: CrmView;
  onNavigate: (view: CrmView) => void;
  children?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [more, setMore] = useState(false);
  const go = (id: CrmView) => {
    setExpanded(false);
    setMore(false);
    onNavigate(id);
  };
  return (
    <>
      <button
        className={styles.toggle}
        type="button"
        aria-expanded={expanded}
        aria-controls="crm-sidebar"
        onClick={() => setExpanded(!expanded)}
      >
        <PanelLeft size={18} />
        <span>{expanded ? "Fechar menu" : "Menu"}</span>
        <span
          aria-hidden="true"
          className="ml-auto text-xs font-medium uppercase tracking-widest text-amber-100"
        >
          Travel Frontiers
        </span>
      </button>
      <nav
        id="crm-sidebar"
        aria-label="Menu principal do CRM"
        className={styles.sidebar}
        data-open={expanded}
      >
        <div
          role="img"
          aria-label="Travel Frontiers"
          className={styles.logo}
          style={{
            backgroundImage: "url(/travel-frontiers-logo-black.webp)",
            backgroundPosition: "center",
            backgroundSize: "contain",
            backgroundRepeat: "no-repeat",
          }}
        />
        {primary.map(([id, label, Icon]) => (
          <button
            type="button"
            key={id}
            onClick={() => go(id)}
            aria-current={
              id === view || (id === "payments" && view === "commissions")
                ? "page"
                : undefined
            }
          >
            <Icon size={18} />
            {label}
          </button>
        ))}
        <div className={styles.sub}>
          {(["payments", "commissions"] as const).map((id, i) => (
            <button
              type="button"
              key={id}
              aria-pressed={view === id}
              onClick={() => go(id)}
            >
              {i ? "Comissões" : "Pagamentos"}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          <Ellipsis size={18} />
          Mais
          <ChevronDown size={15} className="ml-auto" />
        </button>
        <div hidden={!more} className={styles.more}>
          {tools.map(([id, label]) => (
            <button
              type="button"
              key={id}
              onClick={() => go(id)}
              aria-current={view === id ? "page" : undefined}
            >
              {label}
            </button>
          ))}
          {children}
        </div>
      </nav>
      {expanded && (
        <button
          type="button"
          className={styles.shade}
          aria-label="Fechar navegação"
          onClick={() => setExpanded(false)}
        />
      )}
    </>
  );
}
