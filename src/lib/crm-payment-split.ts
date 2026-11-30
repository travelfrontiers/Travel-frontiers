import type { FinanceDetail, Receipt } from "./crm-finance";

export type Shares = Record<string, number>; // integer cents
export type SplitSettings = {
  revision: number;
  currency: string;
  quotas: Shares | null;
  receipts: Record<string, { kind: Receipt["kind"]; shares: Shares }>;
};
export type SplitView = { settings: SplitSettings; names: Record<string, string> };

export function travelers(detail: FinanceDetail) {
  const {summary} = detail;
  const ids = [...new Set([...(summary.traveler_ids ?? []), summary.traveler_id].filter((id): id is string => !!id))].sort();
  const count = Math.max(ids.length, detail.traveler_count, (detail.adults ?? 0) + (detail.children_count ?? 0));
  return [...ids, ...Array.from({length: count - ids.length}, (_, index) => "guest-" + (index + 1))];
}
export function payableCents(detail: FinanceDetail) {
  const amount = detail.summary.payable_total ?? detail.summary.total_amount;
  return amount == null ? null : Math.round(amount * 100);
}
export function equalShares(cents: number, ids: string[]): Shares {
  const base = Math.floor(cents / ids.length);
  return Object.fromEntries(ids.map((id, index) => [id, base + Number(index < cents - base * ids.length)]));
}
export function validShares(raw: unknown, ids: string[], total: number | null): raw is Shares {
  if (total == null || !raw || typeof raw !== "object" || Array.isArray(raw) || !ids.length) return false;
  const entries = Object.entries(raw);
  return entries.length > 0 && entries.every(([id, cents]) => ids.includes(id) && Number.isSafeInteger(cents) && cents >= 0)
    && entries.reduce((sum, [, cents]) => sum + cents, 0) === total;
}
export function validQuotas(raw:unknown, ids:string[], total:number|null): raw is Shares {
  return validShares(raw,ids,total) && Object.keys(raw).length === ids.length;
}
export function customerReceipt(r: Receipt) {
  return r.kind === "customer_payment" || r.kind === "customer_refund";
}
export function attributed(r: Receipt, settings: SplitSettings, ids: string[]) {
  const allocation = settings.receipts[r.id];
  if (!allocation && customerReceipt(r) && r.payer_id && ids.includes(r.payer_id))
    return {[r.payer_id]:Math.round(r.amount*100)};
  return allocation?.kind === r.kind && validShares(allocation.shares, ids, Math.round(r.amount * 100)) ? allocation.shares : null;
}
