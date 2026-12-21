import { useState, useRef, useEffect, type ReactNode } from "react";
import {
  House,
  Inbox,
  Plane,
  Users,
  Wallet,
  Ellipsis,
  PanelLeft,
  Search,
  Link2,
  X,
  Banknote,
  BadgePercent,
  ChevronRight,
  PanelLeftOpen,
  Plus,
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
type Result = {
  id: string;
  type: "client" | "trip" | "lead";
  title: string;
  detail: string;
};

export default function CrmWorkspaceNavigation({
  view,
  ready,
  search,
  onResult,
  onCreate,
  onNavigate,
  links,
  moreTools,
  children,
}: {
  view: CrmView;
  ready: boolean;
  search: (term: string) => Result[];
  onResult: (item: Result) => void;
  onCreate: (action: string) => void;
  onNavigate: (view: CrmView) => void;
  links: ReactNode;
  moreTools?: ReactNode;
  children?: ReactNode;
}) {
  const [compact, setCompact] = useState(false);
  const [panel, setPanel] = useState<"search" | "links" | "more" | null>(null);
  const [query, setQuery] = useState("");
  const searchButton = useRef<HTMLButtonElement>(null);
  const linksButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const results = ready && panel === "search" ? search(query) : [];
  function close() {
    setPanel(null);
    setQuery("");
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        !ready ||
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== "k" ||
        e.altKey ||
        e.shiftKey ||
        document.querySelector('dialog[open],[aria-modal="true"]')
      )
        return;
      e.preventDefault();
      setPanel("search");
      input.current?.select();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [ready]);
  useEffect(() => {
    if (!panel) return;
    const trigger =
      panel === "search"
        ? searchButton.current
        : panel === "links"
          ? linksButton.current
          : moreButton.current;
    function dismiss(e: Event) {
      const target = e.target as Node;
      if (!popup.current?.contains(target) && !trigger?.contains(target))
        close();
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close();
      trigger?.focus({ preventScroll: true });
    }
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [panel]);
  function go(id: CrmView) {
    close();
    onNavigate(id);
    document.getElementById("crm-content")?.scrollIntoView({ block: "start" });
  }
  function pick(item: Result) {
    close();
    onResult(item);
  }
  return (
    <div className={styles.rail} data-compact={compact}>
      <nav
        id="crm-sidebar"
        aria-label="Menu principal do CRM"
        className={styles.sidebar}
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
        {ready && (
          <div className={styles.navActions}>
            <label title="Criar ou registar" className={styles.create}>
              <Plus size={18} aria-hidden="true" />
              <span>Criar</span>
              <select
                aria-label="Criar ou registar"
                value=""
                onChange={(event) => {
                  close();
                  onCreate(event.target.value);
                  document
                    .getElementById("crm-content")
                    ?.scrollIntoView({ block: "start" });
                }}
              >
                <option value="">+ Criar</option>
                <option value="lead">Pedido</option>
                <option value="client">Cliente</option>
                <option value="trip">Viagem</option>
                <option value="import">Importar reserva</option>
                <option value="payment">Pagamento</option>
              </select>
            </label>
            <button
              ref={searchButton}
              type="button"
              aria-expanded={panel === "search"}
              aria-label="Pesquisa global"
              title="Pesquisar (⌘ K / Ctrl K)"
              aria-keyshortcuts="Meta+k Control+k"
              aria-controls="crm-search-panel"
              onClick={() =>
                panel === "search" ? close() : setPanel("search")
              }
            >
              <Search size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              ref={linksButton}
              className={styles.linksButton}
              aria-label="Links"
              title="Links"
              aria-expanded={panel === "links"}
              aria-controls="crm-links"
              onClick={() => (panel === "links" ? close() : setPanel("links"))}
            >
              <Link2 size={18} aria-hidden="true" />
              <span>Links</span>
            </button>
            {panel === "links" && (
              <div
                id="crm-links"
                ref={popup}
                className={styles.searchPopup + " " + styles.linkPopup}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest("a")) close();
                }}
              >
                <div className="flex items-center justify-between">
                  <strong>Links</strong>
                  <button
                    type="button"
                    className="grid size-11 place-items-center"
                    aria-label="Fechar links"
                    onClick={() => {
                      close();
                      linksButton.current?.focus({ preventScroll: true });
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>
                {links}
              </div>
            )}
            {panel === "search" && (
              <div
                ref={popup}
                className={styles.searchPopup}
                id="crm-search-panel"
                role="search"
                aria-label="Pesquisa global"
              >
                <div className={styles.searchLine}>
                  <Search size={19} aria-hidden="true" />
                  <input
                    ref={input}
                    autoFocus
                    id="crm-global-search"
                    type="search"
                    aria-label="Pesquisar clientes, viagens ou pedidos"
                    autoComplete="off"
                    placeholder="Cliente, destino, localizador ou PNR…"
                    value={query}
                    onChange={(e) => setQuery(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === "Enter" && results.length === 1) {
                        e.preventDefault();
                        pick(results[0]);
                      }
                      if (e.key === "ArrowDown" && results.length) {
                        e.preventDefault();
                        popup.current
                          ?.querySelector<HTMLButtonElement>("[data-result]")
                          ?.focus();
                      }
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Fechar pesquisa"
                    onClick={() => {
                      close();
                      searchButton.current?.focus();
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>
                <p role="status">
                  {query.trim().length < 2
                    ? "Escreve pelo menos dois caracteres."
                    : results.length === 0
                      ? "Sem resultados."
                      : results.length === 1
                        ? "1 resultado"
                        : results.length + " resultados"}
                </p>
                {results.map((item) => (
                  <button
                    type="button"
                    data-result
                    key={item.type + item.id}
                    onClick={() => pick(item)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                        e.preventDefault();
                        const next =
                          e.key === "ArrowUp"
                            ? e.currentTarget.previousElementSibling
                            : e.currentTarget.nextElementSibling;
                        if (next instanceof HTMLButtonElement) next.focus();
                        else if (e.key === "ArrowUp") input.current?.focus();
                      }
                    }}
                  >
                    <span>
                      {item.type === "trip"
                        ? "Viagem"
                        : item.type === "client"
                          ? "Cliente"
                          : "Pedido"}
                    </span>
                    <strong>{item.title}</strong>
                    <small>{item.detail}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {primary.map(([id, label, Icon]) => (
          <button
            type="button"
            title={label}
            aria-label={label}
            key={id}
            onClick={() => go(id)}
            aria-current={
              id === view || (id === "payments" && view === "commissions")
                ? "page"
                : undefined
            }
          >
            <Icon size={19} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
        <div className={styles.sub}>
          {(
            [
              ["payments", "Pagamentos", Banknote],
              ["commissions", "Comissões", BadgePercent],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              type="button"
              key={id}
              title={label}
              aria-label={label}
              aria-pressed={view === id}
              onClick={() => go(id)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <button
          ref={moreButton}
          type="button"
          aria-label="Mais"
          title="Mais"
          aria-expanded={panel === "more"}
          aria-controls="crm-more"
          onClick={() => (panel === "more" ? close() : setPanel("more"))}
        >
          <Ellipsis size={19} aria-hidden="true" />
          <span>Mais</span>
          <ChevronRight
            size={15}
            aria-hidden="true"
            className={styles.indicator}
          />
        </button>
        <div
          hidden={panel !== "more"}
          id="crm-more"
          ref={panel === "more" ? popup : null}
          className={styles.more}
        >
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
          {panel === "more" && moreTools}
          {children}
        </div>
        <div className={styles.resize}>
          <button
            type="button"
            aria-label={compact ? "Expandir menu" : "Recolher menu"}
            title={compact ? "Expandir menu" : "Recolher menu"}
            onClick={() => {
              close();
              setCompact(!compact);
            }}
          >
            {compact ? <PanelLeftOpen size={18} /> : <PanelLeft size={18} />}
            <span>Recolher</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
