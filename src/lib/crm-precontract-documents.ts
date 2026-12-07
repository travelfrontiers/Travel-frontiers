import type { EmailLanguage } from "./crm-email-templates";

const documents = [
  { slug: "fin", filename: "FIN-GupiTravel.pdf", label: "FIN · Ficha de Informação Normalizada", group: "travel" },
  { slug: "condicoes-gerais", filename: "Condicoes-Gerais-de-Venda-GupiTravel-2026.pdf", label: "Condições gerais de venda", group: "travel" },
  { slug: "seguro-basic", filename: "Garantias-e-Capitais-Seguro-Basic.pdf", label: "Seguro Normal · Garantias e capitais", group: "insurance" },
  { slug: "seguro-silver-plus", filename: "Silver-Plus.pdf", label: "Seguro Plus · Certificado e coberturas (Silver Plus)", group: "insurance" },
  { slug: "seguro-plus-nota", filename: "doc_civ153.pdf", label: "Seguro Plus · Nota informativa sobre cancelamento antecipado", group: "insurance" },
  { slug: "iban", filename: "IbanGupiTravel.pdf", label: "IBAN da GupiTravel", group: "payment" },
] as const;
const origin = "https://promo.travelfrontiers.pt/documentos-pre-contratuais/";
export const precontractInsuranceNote = "Existem duas opções: Normal e Plus. O Plus inclui as coberturas do Normal e acrescenta cancelamento antecipado, nas condições da apólice. Consulta o orçamento para saber qual se aplica à tua viagem.";
const groups = [
  { id: "travel", title: "Documentos da viagem" },
  { id: "insurance", title: "Seguros de viagem" },
  { id: "payment", title: "Dados para pagamento" },
] as const;
export type PrecontractDocument = (typeof documents)[number] & { url: string };
export function precontractDocument(slug: string, names: readonly string[]) {
  return documents.find(doc => doc.slug === slug && names.includes(doc.filename));
}
export function precontractDocumentGroups(names: readonly string[]) {
  if (!names.length || !names.every(name => documents.some(doc => doc.filename === name))) return null;
  return groups.flatMap(group => {
    const items: PrecontractDocument[] = documents.filter(doc => doc.group === group.id && names.includes(doc.filename))
      .map(doc => ({ ...doc, url: origin + doc.slug }));
    return items.length ? [{ ...group, items }] : [];
  });
}
export type PrecontractDocumentGroups = NonNullable<ReturnType<typeof precontractDocumentGroups>>;

const documentation = {
  pt: "1. Passaporte com validade mínima de 6 meses à data de regresso\n2. [Visto, se aplicável]\n3. [Formulários obrigatórios, se aplicável – ex.: Cuba, República Dominicana, etc.]",
  en: "1. Passport valid for at least 6 months on your return date\n2. [Visa, if applicable]\n3. [Mandatory forms, if applicable – e.g. Cuba, Dominican Republic, etc.]",
  fr: "1. Passeport valable au moins 6 mois à la date du retour\n2. [Visa, le cas échéant]\n3. [Formulaires obligatoires, le cas échéant – ex. : Cuba, République dominicaine, etc.]",
};
const documentationNames = ["documentacao", "documentacao_necessaria", "documentos_necessarios", "documentos"];
export const documentationFields = (language: EmailLanguage) => Object.fromEntries(documentationNames.map(name => [name, documentation[language]]));
export function precontractDocumentationBody(body: string, language: EmailLanguage) {
  const pattern = /\{\{(?:documentacao|documentacao_necessaria|documentos_necessarios|documentos)\}\}/;
  if (pattern.test(body)) return body.replace(/:[ \t]*(\{\{(?:documentacao|documentacao_necessaria|documentos_necessarios|documentos)\}\})/g, ":\n$1");
  if (body.includes(documentation[language].split("\n")[0])) return body;
  const heading = {pt:"Documentação",en:"Travel documents",fr:"Documents de voyage"}[language];
  return body.trimEnd() + "\n\n" + heading + ":\n{{documentacao}}";
}

const deliveryNote = {
  pt: "O teu orçamento segue em anexo. Os restantes documentos podem ser descarregados nos links abaixo.",
  en: "Your quote is attached. You can download the other documents using the links below.",
  fr: "Ton devis est joint. Les autres documents sont téléchargeables via les liens ci-dessous.",
};
export function precontractDeliveryBody(body: string, language: EmailLanguage) {
  const trimmed = body.trim();
  if (Object.values(deliveryNote).some(note => trimmed.includes(note))) return trimmed;
  // Only rewrite references to attachments, not the underlying terms or acceptance instructions.
  const text = trimmed
    .replace(/\b(?:os )?documentos anexos\b/gi, "os documentos indicados neste email")
    .replace(/\b(?:the )?attached documents\b/gi, "the documents listed in this email")
    .replace(/\b(?:les )?documents joints\b/gi, "les documents indiqués dans cet e-mail")
    .replace(/(^|\n)([^\n]*\bFIN\b[^\n]*condições gerais[^\n]*\banex[oa]s?\b[^\n]*|[^\n]*\banex[oa]s?\b[^\n]*\bFIN\b[^\n]*condições gerais[^\n]*)(?=\n|$)/gi,
      (_all, newline: string, line: string) => newline + line.replace(/\b(?:em anexo|anexos|anexas)\b/gi, "nos documentos deste email"));
  return text + "\n\n" + deliveryNote[language];
}
