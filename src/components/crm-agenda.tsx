import { Wallet, Plane, MessagesSquare, ChevronRight, ListTodo } from "lucide-react";
import type { DashboardPayment, DashboardPriority } from "@/lib/crm-dashboard";
import { formatMoney, formatFinanceDate } from "@/lib/crm-finance";
type Row = {
  id: string;
  title: string;
  description: string;
  date: string | null;
  open: () => void;
};
export default function CrmAgenda({
  payments,
  priorities,
  today,
  pay,
  open,
  loading,
  contactsUnavailable,
  tripsUnavailable,
}: {
  payments: DashboardPayment[] | null;
  priorities: DashboardPriority[];
  today: string;
  pay: (p: DashboardPayment) => void;
  open: (item: DashboardPriority) => void;
  loading: boolean;
  contactsUnavailable: boolean;
  tripsUnavailable: boolean;
}) {
  const due: Row[] = (payments ?? [])
    .filter((p) => Number(p.amount_remaining) > 0)
    .sort((a, b) => a.due_on.localeCompare(b.due_on))
    .map((p) => ({
      id: p.id,
      title: p.destination || "Viagem",
      description: [p.reference, formatMoney(p.amount_remaining, p.currency)]
        .filter(Boolean)
        .join(" · "),
      date: p.due_on,
      open: () => pay(p),
    }));
  const items = (kind: DashboardPriority["kind"] | "actions"): Row[] =>
    priorities
      .filter((i) => kind === "actions" ? !["checkin", "followup", "payment"].includes(i.kind) : i.kind === kind)
      .map((i) => ({
        id: i.id,
        title: i.title.replace(/^Check-in · /, ""),
        description: i.detail,
        date: i.date,
        open: () => open(i),
      }));
  const groups = [
    ["Tarefas e ações prioritárias", ListTodo, items("actions"), tripsUnavailable],
    ["Pagamentos a vencer", Wallet, due, !payments],
    ["Próximos check-ins", Plane, items("checkin"), tripsUnavailable],
    [
      "Contactos por fazer",
      MessagesSquare,
      items("followup"),
      contactsUnavailable,
    ],
  ] as const;
  return (
    <section aria-label="Agenda" className="mb-5 grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
      {groups.map(([label, Icon, rows, missing]) => (
        <article
          key={label}
          className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4"
        >
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <Icon className="size-4 shrink-0 text-orange-800" />
            {label}
            <span className="ml-auto text-xs text-slate-500">
              {missing ? "" : rows.length}
            </span>
          </h3>
          {missing && (
            <p className="mt-3 text-sm">
              {loading ? "A consultar…" : "Dados incompletos"}
            </p>
          )}
          {!rows.length && !missing && (
            <p className="mt-3 text-sm text-slate-500">Sem pendências</p>
          )}
          <ul className="mt-2 max-h-52 divide-y divide-slate-200 overflow-auto">
            {rows.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={item.open}
                  className="flex w-full items-center gap-1 py-2 text-left hover:bg-slate-50"
                >
                  <span className="min-w-0 flex-1 break-words">
                    <span
                      className={
                        "block text-xs font-medium " +
                        (item.date && item.date < today
                          ? "text-rose-800"
                          : "text-orange-800")
                      }
                    >
                      {item.date === today
                        ? "Hoje"
                        : item.date
                          ? formatFinanceDate(item.date)
                          : "Sem data"}
                    </span>
                    <strong className="block text-sm">{item.title}</strong>
                    <span className="text-xs text-slate-600">
                      {item.description}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  );
}
