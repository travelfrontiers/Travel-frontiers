import type { NextRequest } from "next/server";
import { crmConfig, CrmError, failure, privateJson, rows, uuid } from "@/lib/crm-office-api";
import { addDays, lisbonDay } from "@/lib/crm-calendar";
import { formatMoney, paymentScheduleLabel, type PaymentSchedule } from "@/lib/crm-finance";
import type { TripAlert } from "@/lib/crm-trip-alerts";

export async function GET(request: NextRequest) {
  try {
    const config = await crmConfig(request);
    const id = request.nextUrl.searchParams.get("trip_id");
    if (!uuid(id)) throw new CrmError("Viagem inválida.");
    const today = lisbonDay(new Date().toISOString());
    const [payments, proposals] = await Promise.all([
      rows<PaymentSchedule>(config, "crm_payment_deadlines", new URLSearchParams({
        trip_id: "eq." + id, select: "id,label,due_on,currency,amount_remaining",
        amount_remaining: "gt.0",
        status: "neq.cancelled", archived_at: "is.null", order: "due_on,id",
      })),
      rows<{ id: string; title: string; valid_until: string }>(config, "crm_proposals_overview", new URLSearchParams({
        trip_id: "eq." + id, select: "id,title,valid_until", status: "in.(draft,sent)",
        valid_until: "lte." + addDays(today, 14), order: "valid_until,id",
      })),
    ]);
    const alerts: TripAlert[] = [
      ...payments.filter(item => item.due_on <= addDays(today, 7)).map(item => ({ id: item.id, date: item.due_on,
        title: paymentScheduleLabel(item.label) + " · " + formatMoney(item.amount_remaining, item.currency) + " em falta",
        kind: "Prestação" as const, target: { type: "trip" as const, id, finance: true } })),
      ...proposals.map(item => ({ id: item.id, date: item.valid_until, title: item.title,
        kind: "Validade de proposta" as const, target: { type: "proposal" as const, id: item.id } })),
    ];
    const next = payments[0];
    return privateJson({ alerts, nextPayment: next ? { date: next.due_on, amount: formatMoney(next.amount_remaining, next.currency) } : null });
  } catch (cause) { return failure(cause); }
}
