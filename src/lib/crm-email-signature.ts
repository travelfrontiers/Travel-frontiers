import type { EmailLanguage } from "./crm-email-templates";
import { precontractInsuranceNote, type PrecontractDocumentGroups } from "./crm-precontract-documents";

export const emailSignatureImage = "https://promo.travelfrontiers.pt/email-signature.png";
export const emailSignatureName = "Tiago Ferreira · Travel Frontiers · GupiTravel";
export const emailSignatureSite = "https://www.travelfrontiers.pt";

const documentCopy = {
  pt: { fin: "FIN · Ficha de Informação Normalizada", terms: "Condições gerais de venda" },
  en: { fin: "Standard Information Form (FIN)", terms: "General terms of sale" },
  fr: { fin: "Formulaire d’information standard (FIN)", terms: "Conditions générales de vente" },
};

export type QuoteDocumentLinks = { fin: string; terms: string };

export function configuredQuoteDocuments(): QuoteDocumentLinks | null {
  const httpsLink = (value: string | undefined) => {
    const trimmed = value?.trim();
    const url = trimmed && trimmed.length <= 2000 ? URL.parse(trimmed) : null;
    return url?.protocol === "https:" && !url.username && !url.password ? url.href : null;
  };
  const fin = httpsLink(process.env.CRM_QUOTE_FIN_URL);
  const terms = httpsLink(process.env.CRM_QUOTE_TERMS_URL);
  return fin && terms && fin !== terms ? { fin, terms } : null;
}

export function quoteDocumentItems(language: EmailLanguage, links: QuoteDocumentLinks | null) {
  return links ? (["fin", "terms"] as const).map(role => ({ label: documentCopy[language][role], url: links[role] })) : [];
}

const originalQuoteEnding = {
  pt: "Junto envio a FIN e as condições gerais de venda. Para aceitares, responde a este email a indicar que leste e aceitas a proposta desta versão e os documentos anexos.",
  en: "The standard information form and general terms are attached. To accept, please reply confirming that you have read and accept this version of the proposal and its attachments.",
  fr: "Le formulaire d’information standard et les conditions générales sont joints. Pour accepter, réponds à cet e-mail en confirmant que tu as lu et accepté cette version de la proposition et les pièces jointes.",
};
const linkedQuoteEnding = {
  pt: "Podes consultar a FIN e as condições gerais de venda nos links abaixo. Para aceitares, responde a este email a confirmar que leste e aceitas esta versão da proposta e esses documentos.",
  en: "You can read the Standard Information Form and General Terms of Sale using the links below. To accept, reply confirming that you have read and accept this version of the proposal and those documents.",
  fr: "Le formulaire d’information standard et les conditions générales de vente sont accessibles via les liens ci-dessous. Pour accepter, réponds à cet e-mail en confirmant que tu as lu et accepté cette version de la proposition et ces documents.",
};

export function quoteBodyWithLinks(body: string, language: EmailLanguage) {
  return body.replace(originalQuoteEnding[language], linkedQuoteEnding[language]);
}

const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, character => escapes[character]);

type TravelEmailContent = { text: string; html: string; contactText: string; contactHtml: string };
const bodyHtml = (body: string) => escapeHtml(body).replace(/\r\n|\r|\n/g, "<br>");
const bodyBlock = (body: string) => '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55">'+bodyHtml(body)+'</div>';

// The operator's draft stays editable. Insert the document cards before the
// contact paragraph; a custom closing still remains after the cards.
function travelEmailBody(body: string, language: EmailLanguage, content: TravelEmailContent) {
  const paragraphs = body.replace(/\r\n|\r/g,"\n").split(/\n[ \t]*\n/);
  const contactPattern = {pt:/^se tiveres dúvidas(?:\b|[ ,])/i,en:/^if you have any questions\b/i,fr:/^si tu as des questions\b/i}[language];
  const closingPattern = {pt:/^(?:um abraço|cumprimentos|obrigado|até breve)(?:[,!\s]|$)/i,en:/^(?:best wishes|kind regards|best regards|regards|thank you)(?:[,!\s]|$)/i,fr:/^(?:à bientôt|cordialement|bien à toi|merci)(?:[,!\s]|$)/i}[language];
  const contact = paragraphs.findIndex(part=>contactPattern.test(part.trim()));
  const closing = paragraphs.findIndex(part=>closingPattern.test(part.trim()));
  const insertAt = contact>=0 ? contact : closing>=0 ? closing : paragraphs.length;
  const before=paragraphs.slice(0,insertAt).join("\n\n");
  const contactBody=contact>=0 ? paragraphs[contact] : "";
  const after=paragraphs.slice(insertAt+(contact>=0?1:0)).join("\n\n");
  const text=[before,content.text,contactBody,content.contactText,after].filter(Boolean).join("\n\n");
  const html=[before?bodyBlock(before):"",content.html,contactBody?bodyBlock(contactBody):"",content.contactHtml,
    after?'<div style="margin-top:18px">'+bodyBlock(after)+'</div>':""].filter(Boolean).join("\n");
  return {text,html};
}

export function formatCrmEmail(body: string, language: EmailLanguage, links: QuoteDocumentLinks | null, signatureCid: string, precontractGroups?: PrecontractDocumentGroups | null, travel?: TravelEmailContent | null) {
  const documents = quoteDocumentItems(language, links);
  const textName = /Tiago Ferreira\s+Travel Frontiers\s*$/i.test(body) ? ""
    : /(?:^|\n)Tiago Ferreira\s*$/i.test(body) ? "Travel Frontiers · GupiTravel\n" : emailSignatureName + "\n";
  const textSignature = textName + emailSignatureSite;
  const precontractText = (precontractGroups ?? []).map(group => [
    group.title,
    ...group.items.map(item => "• " + item.label + ": " + item.url),
    ...(group.id === "insurance" ? [precontractInsuranceNote] : []),
  ].join("\n"));
  const formattedBody = travel ? travelEmailBody(body, language, travel) : {text:body,html:bodyBlock(body)};
  const text = [formattedBody.text, ...precontractText, textSignature,
    ...documents.map(({ label, url }) => label + ": " + url)].join("\n\n");
  const precontractHtml = (precontractGroups ?? []).map(group =>
    '<div style="font-family:Arial,sans-serif;font-size:15px;margin-top:18px"><strong>' + escapeHtml(group.title) + '</strong><ul>' +
    group.items.map(item => '<li style="margin-top:5px"><a href="' + escapeHtml(item.url) + '">' + escapeHtml(item.label) + '</a></li>').join("") +
    '</ul>' + (group.id === "insurance" ? '<p style="font-size:13px;color:#444">' + escapeHtml(precontractInsuranceNote) + '</p>' : '') + '</div>').join("");
  const html = `<!doctype html><html lang="${language}"><body>
${formattedBody.html}
${precontractHtml}
<div style="margin-top:20px">
  <a href="${emailSignatureSite}"><img src="cid:${escapeHtml(signatureCid)}" alt="${emailSignatureName}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0"></a>
  ${documents.map(({ label, url }) => `<div style="font-family:Arial,sans-serif;font-size:14px;margin-top:6px"><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></div>`).join("")}
</div></body></html>`;
  return { text, html };
}
