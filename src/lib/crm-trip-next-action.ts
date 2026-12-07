import { addDays } from "./crm-calendar";
import { formatFinanceDate, type FinanceSummary } from "./crm-finance";
import type { TripAlert } from "./crm-trip-alerts";

export type TripQuickAction = { label: string; due?: string; alert?: TripAlert };

export function tripNextAction(today: string, finance: FinanceSummary | undefined, alerts: TripAlert[]): TripQuickAction | undefined {
  const date = finance?.next_due_on || undefined;
  const payment = (): TripQuickAction => ({
    label: finance?.overdue_count ? "Prestação em atraso" : date === today ? "Prestação vence hoje" :
      date === addDays(today, 1) ? "Prestação vence amanhã" : "Prestação · " + formatFinanceDate(date ?? ""),
    due: date,
  });
  if (finance?.overdue_count) return payment();
  const passport = alerts.find(alert => alert.kind === "Passaporte");
  if (passport) return { label: "Rever passaporte antes da partida", alert: passport };
  if (date && date <= addDays(today, 7) && (finance?.balance ?? 0) > 0) return payment();
  const alert = alerts[0];
  if (!alert) return;
  return { label: alert.kind === "Documento" ? "Rever documento · " + alert.title :
    alert.kind === "Tarefa" ? alert.title : alert.kind + " · " + alert.title, alert };
}
