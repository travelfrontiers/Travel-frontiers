import {additionalInsuranceSales, insuranceCommission, insurancePricing, isAdditionalInsurance} from "@/lib/crm-insurance";
import {roundEuro} from "@/lib/commission";
import {crmConfig, rows} from "@/lib/crm-office-api";
import type {FinanceSummary} from "@/lib/crm-finance";
type InsuranceSale = Parameters<typeof additionalInsuranceSales>[0][number] & { commission_paid_on?:string|null; trip_id: string; id: string; title: string };

export async function loadInsuranceSales(config: Awaited<ReturnType<typeof crmConfig>>, tripId?: string) {
  const params = new URLSearchParams({
    select: "id,title,trip_id,service_type,details,commission_paid_on,finance_source,service_status,sale_price,net_cost,service_commission,service_adjustment,finance_currency,finance_basis,finance_quantity",
    service_type: "eq.insurance", service_status: "neq.cancelled", sale_price: "not.is.null", order: "id",
  });
  if (tripId) params.set("trip_id", "eq." + tripId);
  return rows<InsuranceSale>(config, "crm_trip_services", params);
}

export function includeInsurance(summary: FinanceSummary, sales: readonly InsuranceSale[]) {
  const insuranceSales = (additionalInsuranceSales(sales).get(summary.currency.toUpperCase()) ?? 0) / 100;
  const additional_commissions = sales.filter(s => isAdditionalInsurance(s) && s.service_commission != null && s.finance_currency).map(s => {
    const quantity = s.finance_basis === "person" ? s.finance_quantity ?? 1 : 1;
    const amount = Math.round(insuranceCommission(s) * 100) * quantity / 100;
    return { id: s.id, paid_on:s.commission_paid_on, label: s.title || "Seguro", currency: s.finance_currency!.toUpperCase(), amount,
      received: s.service_status === "completed" ? amount : 0 };
  });
  if (!insuranceSales || summary.total_amount == null) return { ...summary, additional_commissions };
  const eligible = sales.filter(s => isAdditionalInsurance(s) && s.service_status !== "cancelled" && s.sale_price != null && s.finance_currency?.toUpperCase() === summary.currency.toUpperCase());
  const agency = eligible.every(s => s.net_cost != null) ? eligible.reduce((total, s) => {
    const cents = s.service_status === "completed" && s.service_commission != null
      ? Math.round(s.sale_price! * 100) - Math.round(s.service_commission * 100)
      : insurancePricing(Math.round(s.net_cost! * 100), 0).gupi;
    return total + cents * (s.finance_basis === "person" ? s.finance_quantity ?? 1 : 1);
  }, 0) / 100 : null;
  return {
    ...summary,
    additional_commissions,
    insurance_agency: agency,
    insurance_sales: insuranceSales,
    payable_total: roundEuro((summary.payable_total ?? summary.total_amount) + insuranceSales),
    balance: summary.balance == null ? null : roundEuro(summary.balance + insuranceSales),
    unscheduled_amount: summary.unscheduled_amount == null ? null : roundEuro(summary.unscheduled_amount + insuranceSales),
  };
}


export async function loadFinanceSummaries(config:Awaited<ReturnType<typeof crmConfig>>,params:URLSearchParams){
    const [trips, sales] = await Promise.all([
      rows<FinanceSummary>(config,"crm_commission_overview",params),
      loadInsuranceSales(config),
    ]);
    const salesByTrip = new Map<string, InsuranceSale[]>();
    for (const sale of sales) {
      const tripSales = salesByTrip.get(sale.trip_id) ?? [];
      tripSales.push(sale);
      salesByTrip.set(sale.trip_id, tripSales);
    }
    return trips.map(trip => includeInsurance(trip, salesByTrip.get(trip.trip_id) ?? []));

}
