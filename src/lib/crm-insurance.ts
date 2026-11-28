import type { ServiceFinance } from "./crm-service-finance";

export const insuranceFinanceSource = "Insure · GupiTravel 25% sobre o valor GupiTravel";
export const legacyInsuranceFinanceSource = "Insure · GupiTravel 25% sobre NET";
export const additionalInsuranceMarker = "Seguro adicional Travel Frontiers";

export function isAdditionalInsurance(service: { service_type: string; details: string | null; finance_source?: string | null }) {
  return service.service_type === "insurance" && (
    service.details === additionalInsuranceMarker ||
    service.finance_source === insuranceFinanceSource ||
    service.finance_source === legacyInsuranceFinanceSource
  );
}

export function insurancePricing(netCents: number, saleCents: number) {
  const gupi = Math.round(netCents * 4 / 3);
  return { gupi, agency: gupi - netCents, margin: saleCents - gupi };
}

export function insuranceCommission(service: Partial<ServiceFinance>) {
  if (service.finance_source === legacyInsuranceFinanceSource && service.service_status !== "completed" &&
      service.net_cost != null && service.sale_price != null && service.service_commission != null) {
    const { margin } = insurancePricing(Math.round(service.net_cost * 100), Math.round(service.sale_price * 100));
    return Math.max(0, margin) / 100;
  }
  return service.service_commission ?? 0;
}
