import type { EmailLanguage } from "./crm-email-templates";

const extraLabels = {
  pt: { referencia: "Referência", operador: "Operador", viajantes: "Viajantes", voos: "Voos", hotel_regime: "Alojamento e regime", seguro: "Seguro registado", plano_pagamentos: "Pagamentos previstos", cancelamento: "Datas e condições de cancelamento" },
  en: { referencia: "Reference", operador: "Operator", viajantes: "Travellers", voos: "Flights", hotel_regime: "Accommodation and board", seguro: "Recorded insurance", plano_pagamentos: "Scheduled payments", cancelamento: "Cancellation dates and terms" },
  fr: { referencia: "Référence", operador: "Organisateur", viajantes: "Voyageurs", voos: "Vols", hotel_regime: "Hébergement et pension", seguro: "Assurance enregistrée", plano_pagamentos: "Échéances prévues", cancelamento: "Dates et conditions d’annulation" },
};

const aliases: Record<string, string[]> = {
  referencia: ["referencia", "localizador", "numero_reserva"],
  operador: ["operador", "operador_turistico"],
  viajantes: ["viajantes", "numero_viajantes"],
  voos: ["voos", "detalhes_voos"],
  hotel_regime: ["hotel_regime", "hotel", "alojamento", "regime"],
  seguro: ["seguro", "seguro_contratado"],
  plano_pagamentos: ["plano_pagamentos", "calendario_pagamentos", "condicoes_pagamento", "prazo_restante"],
  cancelamento: ["cancelamento", "datas_cancelamento", "datas_de_cancelamento", "condicoes_cancelamento", "condicoes_de_cancelamento"],
};

export function precontractBodyWithFields(body: string, fields: Record<string,string>, language: EmailLanguage) {
  const tokens = new Set([...body.matchAll(/\{\{([a-z_]+)\}\}/g)].map(match => match[1]));
  const labels = extraLabels[language];
  const lines = (Object.keys(labels) as Array<keyof typeof labels>).flatMap(key =>
    fields[key]?.trim() && !aliases[key].some(token => tokens.has(token))
      ? [labels[key] + ":" + (key === "cancelamento" || key === "voos" || key === "plano_pagamentos" ? "\n" : " ") + "{{" + key + "}}"]
      : []);
  return lines.length ? body.trimEnd() + "\n\n" + lines.join("\n\n") : body;
}
