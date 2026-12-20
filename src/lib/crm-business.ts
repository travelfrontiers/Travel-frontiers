import { addDays, lisbonDay } from "./crm-calendar";
import { commissionProducts, outstanding, type FinanceSummary } from "./crm-finance";

export const saleStates = ["confirmed", "travelling", "completed"];
export type SaleEvent = { trip_id: string; created_at: string; status: string; previous: string | null };
export type CommissionMovement = { trip_id: string; paid_on: string; amount: number; kind: "commission_payment" | "commission_refund" };
export type BusinessData = { confirmedOn: Record<string, string>; receipts: CommissionMovement[] | null };
type Money = Map<string, number>;

export function businessMonths(today: string) {
  const current = today.slice(0, 7);
  const prior = new Date(current + "-01T12:00:00Z");
  prior.setUTCMonth(prior.getUTCMonth() - 1);
  return [current, prior.toISOString().slice(0, 7)] as const;
}

export type BusinessPeriod = "month" | "previous" | "year" | "all" | "history";
type BusinessRange = { from: string | null; through: string };

export function businessRange(period: BusinessPeriod, today: string): BusinessRange {
  const [current, previous] = businessMonths(today);
  if (period === "all") return { from: "2026-09-01", through: today };
  if (period === "history") return { from: null, through: today };
  if (period === "year") return { from: today.slice(0, 4) + "-01-01", through: today };
  if (period === "previous") return { from: previous + "-01", through: addDays(current + "-01", -1) };
  return { from: current + "-01", through: today };
}

export function confirmationDates(events: SaleEvent[]) {
  const dates: Record<string, string> = {};
  for (const event of events) {
    if (!saleStates.includes(event.status) || saleStates.includes(event.previous ?? "")) continue;
    const day = lisbonDay(event.created_at);
    if (!dates[event.trip_id] || dates[event.trip_id] < day) dates[event.trip_id] = day;
  }
  return dates;
}

function add(target: Money, currency: string, value: number) {
  target.set(currency, (target.get(currency) ?? 0) + Math.round(value * 100));
}
function balances(rows: FinanceSummary[]) {
  const result: Money = new Map();
  let unknown = 0;
  for (const row of rows) {
    if (row.archived_at || row.status!=="completed") continue;
    for (const product of commissionProducts(row)) {
      const remaining = outstanding(product);
      if (remaining === null) unknown++;
      else if (remaining > 0) add(result, product.currency, remaining);
    }
  }
  return { result, unknown };
}

export function summarizeBusiness(rows: FinanceSummary[], data: BusinessData, {from, through}: BusinessRange) {
  const sales: Money = new Map(), expected: Money = new Map(), received: Money = new Map();
  const byId = new Map(rows.map(row => [row.trip_id, row]));
  let missingAmounts = 0, missingCommissions = 0, undated = 0;
  const sold = rows.filter(row => {
    if (!saleStates.includes(row.status)) return false;
    const date = data.confirmedOn[row.trip_id];
    if (!date) { undated++; return false; }
    return (!from || date >= from) && date <= through;
  }).sort((a,b) => data.confirmedOn[b.trip_id].localeCompare(data.confirmedOn[a.trip_id]) || a.trip_id.localeCompare(b.trip_id));
  for (const row of sold) {
    const total = row.payable_total ?? row.total_amount;
    if (total == null) missingAmounts++;
    else add(sales,row.currency,total);
    for (const product of commissionProducts(row)) {
      if (product.amount === null) missingCommissions++;
      else add(expected,product.currency,product.amount);
    }
  }
  const undatedInsurance: Money = new Map();
  for (const row of rows) {
    for (const product of row.additional_commissions ?? []) {
      if (!product.received) continue;
      if (!product.paid_on) add(undatedInsurance,product.currency,product.received);
      else if ((!from || product.paid_on >= from) && product.paid_on <= through)
        add(received,product.currency,product.received);
    }
  }
  let unknownMovement = false;
  for (const receipt of data.receipts ?? []) {
    if ((from && receipt.paid_on < from) || receipt.paid_on > through) continue;
    const trip = byId.get(receipt.trip_id);
    if (!trip) { unknownMovement = true; continue; }
    add(received,trip.currency,receipt.amount * (receipt.kind === "commission_refund" ? -1 : 1));
  }
  return { sold, undatedInsurance, sales, expected, received: data.receipts && !unknownMovement ? received : null,
    missingAmounts, missingCommissions, undated, pending: balances(rows) };
}
