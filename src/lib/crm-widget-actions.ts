import { addDays } from "./crm-calendar";
import { bookingAlerts, tripContextAlerts } from "./crm-trip-alerts";
import type { BookingDetails } from "./crm-booking-details";

type Trip = Omit<Parameters<typeof tripContextAlerts>[0], "tasks">;
type Task = Parameters<typeof tripContextAlerts>[0]["tasks"][number];
type Service = Parameters<typeof bookingAlerts>[0]["services"][number];
export type WidgetTrip = Trip;
export type WidgetTask = Omit<Task, "title"> & { trip_id: string };
export type WidgetService = Omit<Service, "title" | "booking"> & { trip_id: string; booking_status: BookingDetails["status"] | null };

// Only the kind and date leave the server; never names, free text or record IDs.
export function widgetActions(trips: WidgetTrip[], tasks: WidgetTask[], services: WidgetService[], today: string, now: number) {
  const through = addDays(today, 14);
  const alerts = trips.filter(trip => !trip.archived_at && trip.status !== "cancelled").flatMap(trip => {
    const tripTasks = tasks.filter(task => task.trip_id === trip.id).map(task => ({ ...task, title: "" }));
    const active = trip.status !== "completed";
    const context = tripContextAlerts({ ...trip, departure_date: active ? trip.departure_date : null,
      return_date: active ? trip.return_date : null, tasks: tripTasks }, today, [], null);
    const reservations = active ? bookingAlerts({ ...trip, tasks: [], services: services.filter(s => s.trip_id === trip.id)
      .map(s => ({ ...s, title: "", booking: { status: s.booking_status ?? "pending" } })) }, today, now) : [];
    return [...context.map(a => ({ date: a.date, kind: a.kind })), ...reservations.map(a => ({
      date: services.find(s => s.id === a.id)?.starts_on ? a.date : null, kind: a.kind,
    }))];
  }).filter(a => a.date === null || a.date <= through).sort((a,b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
  return { pending: alerts.length, urgent: alerts.filter(a => a.date !== null && a.date <= today).length,
    next: alerts[0]?.date ?? null, nextKind: alerts[0]?.kind ?? null };
}
