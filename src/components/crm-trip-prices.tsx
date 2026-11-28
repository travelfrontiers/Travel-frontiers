import { formatMoney } from "@/lib/crm-finance";
import { additionalInsuranceSales } from "@/lib/crm-insurance";

export function TripInsurancePrices({ services, reservation, currency, onInsurance }: {
  services: Parameters<typeof additionalInsuranceSales>[0];
  reservation: number | null;
  currency: string;
  onInsurance: () => void;
}) {
  const sales = additionalInsuranceSales(services);
  if (!sales.size) return null;
  const insurance = [...sales].map(([unit, value]) => formatMoney(value / 100, unit)).join(" + ");
  const matchingCurrency = sales.get(currency.toUpperCase());
  const total = reservation != null && sales.size === 1 && matchingCurrency != null
    ? (Math.round(reservation * 100) + matchingCurrency) / 100
    : null;
  return <>
    <div><dt className="text-slate-600">Seguros adicionais</dt><dd><button type="button" className="min-h-11 font-semibold underline" onClick={onInsurance}>{insurance}</button></dd></div>
    {total != null && <div><dt className="text-slate-600">Total com seguros</dt><dd className="flex min-h-11 items-center font-semibold tabular-nums">{formatMoney(total, currency)}</dd></div>}
  </>;
}

export function TripPrices({ gross, net, currency, onCommission }: {
  gross: number | null; net: number | null; currency: string; onCommission: () => void;
}) {
  return <dl className="my-3 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm">
    <div><dt className="text-slate-600">Valor bruto</dt><dd className="font-semibold tabular-nums">{formatMoney(gross, currency)}</dd></div>
    <div><dt className="text-slate-600">Valor net</dt><dd><button type="button" onClick={onCommission}
      className="text-left font-semibold tabular-nums underline">{net == null ? "Por calcular" : formatMoney(net, currency)}</button></dd></div>
  </dl>;
}
