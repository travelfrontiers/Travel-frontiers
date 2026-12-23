import { timingSafeEqual } from "node:crypto";
import { isAuthorizedStudioUser, supabaseAdminConfig } from "@/lib/crm-api";
import { privateJson, rows } from "@/lib/crm-office-api";
import { addDays, lisbonDay } from "@/lib/crm-calendar";
import { bookingAlerts } from "@/lib/crm-trip-alerts";
import { widgetActions, type WidgetTrip, type WidgetTask, type WidgetService } from "@/lib/crm-widget-actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Trip = Pick<Parameters<typeof bookingAlerts>[0], "id" | "status" | "archived_at">;
type Flight = Parameters<typeof bookingAlerts>[0]["services"][number];
type Task = Parameters<typeof bookingAlerts>[0]["tasks"][number] & {
  crm_trips: Trip;
  crm_trip_services: Omit<Flight, "title" | "booking"> & { booking_status: string | null };
};

function widgetAuthorized(request: Request) {
  const configured = process.env.CRM_IPHONE_WIDGET_TOKEN;
  const supplied = request.headers.get("authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  return !!configured && /^[0-9a-f]{64}$/.test(configured) && !!supplied &&
    timingSafeEqual(Buffer.from(configured, "hex"), Buffer.from(supplied, "hex"));
}

// Only the existing CRM account can pair a device. A widget key cannot pair another device.
export async function POST(request: Request) {
  if (widgetAuthorized(request) || !await isAuthorizedStudioUser(request)) {
    return privateJson({ error: "Acesso não autorizado." }, 401);
  }
  const token = process.env.CRM_IPHONE_WIDGET_TOKEN;
  if (!token || !/^[0-9a-f]{64}$/.test(token)) {
    return privateJson({ error: "A ligação ao widget ainda não está ativa." }, 503);
  }
  return privateJson({ token });
}

export async function GET(request: Request) {
  if (!widgetAuthorized(request)) return privateJson({ error: "Acesso não autorizado." }, 401);
  const config = supabaseAdminConfig();
  if (!config) return privateJson({ error: "Resumo indisponível." }, 503);
  const now = new Date();
  const updatedAt = now.toISOString();
  const today = lisbonDay(updatedAt);
  const paymentsThrough = addDays(today, 7);
  const checkinsThrough = addDays(today, 14);
  try {
    const [payments, tasks, trips, manualTasks, services] = await Promise.all([
      rows<{ due_on: string }>(config, "crm_payment_deadlines", new URLSearchParams({
        select: "due_on", status: "neq.cancelled", archived_at: "is.null",
        amount_remaining: "gt.0", due_on: "lte." + paymentsThrough, order: "due_on,id",
      })),
      rows<Task>(config, "crm_trip_tasks", new URLSearchParams({
        select: "id,due_at,source_service_id,crm_trips!inner(id,status,archived_at),crm_trip_services!inner(id,service_type,starts_on,ends_on,departure_at,booking_status:booking->>status)",
        completed: "eq.false", due_at: "lt." + addDays(checkinsThrough, 2) + "T00:00:00Z",
        "crm_trips.status": "not.in.(cancelled,completed)", "crm_trips.archived_at": "is.null",
        "crm_trip_services.service_type": "eq.flight", order: "due_at,id",
      })),
      rows<WidgetTrip>(config, "crm_trips", new URLSearchParams({
        select: "id,status,archived_at,departure_date,return_date", archived_at: "is.null", status: "neq.cancelled", order: "id",
      })),
      rows<WidgetTask>(config, "crm_trip_tasks", new URLSearchParams({
        select: "id,trip_id,due_at,completed,source_service_id,crm_trips!inner(status,archived_at)",
        "crm_trips.archived_at": "is.null", "crm_trips.status": "neq.cancelled", completed: "eq.false", source_service_id: "is.null",
        due_at: "lt." + addDays(checkinsThrough, 2) + "T00:00:00Z", order: "due_at,id",
      })),
      rows<WidgetService>(config, "crm_trip_services", new URLSearchParams({
        select: "id,trip_id,service_type,starts_on,ends_on,departure_at,booking_status:booking->>status,crm_trips!inner(status,archived_at)",
        "crm_trips.archived_at": "is.null", "crm_trips.status": "not.in.(cancelled,completed)",
        service_type: "in.(flight,accommodation)", order: "id",
      })),
    ]);
    const checkins = tasks.flatMap(task => {
      if (!task.due_at || !Number.isFinite(Date.parse(task.due_at))) return [];
      const { booking_status, ...flight } = task.crm_trip_services;
      const trip = { ...task.crm_trips, departure_date: null, return_date: null };
      const alerts = bookingAlerts({
        ...trip,
        tasks: [{ id: task.id, source_service_id: task.source_service_id, due_at: task.due_at, title: "", completed: false }],
        services: [{ ...flight, title: "", booking: { status: booking_status === "cancelled" ? "cancelled" : "confirmed" } }],
      }, today, now.getTime());
      return alerts.some(item => item.kind === "Check-in") ? [task.due_at] : [];
    }).sort((a, b) => Date.parse(a) - Date.parse(b));
    const activePayments = payments.filter(item => item.due_on >= today);
    return privateJson({
      version: 1, updatedAt,
      payments: { pending: activePayments.length, overdue: payments.length - activePayments.length, next: activePayments[0]?.due_on ?? null },
      actions: widgetActions(trips, manualTasks, services, today, now.getTime()),
      checkins: { pending: checkins.length, open: checkins.filter(at => Date.parse(at) <= now.getTime()).length, next: checkins[0] ?? null },
    });
  } catch {
    // A data-source failure must never become "zero pending".
    return privateJson({ error: "Não foi possível atualizar o resumo." }, 502);
  }
}
