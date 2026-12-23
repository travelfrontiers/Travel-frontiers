import type { EmailLanguage } from "./crm-email-templates";

export const agencyBanks = ["CGD", "ABANCA"] as const;
export type AgencyBank = typeof agencyBanks[number];

function validIban(value: string | undefined, bankCode: string) {
  const clean = value?.replace(/\s/g, "").toUpperCase() ?? "";
  if (!/^PT50\d{21}$/.test(clean) || clean.slice(4, 8) !== bankCode) return null;
  const digits = clean.slice(4) + "2529" + clean.slice(2, 4);
  let remainder = 0;
  for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1 ? clean.match(/.{1,4}/g)!.join(" ") : null;
}

// Server-side only. Preserve the existing CGD secret and never expose either in the public source.
export function agencyIban(bank: AgencyBank) {
  return bank === "CGD" ? validIban(process.env.CRM_GUPITRAVEL_IBAN, "0035")
    : validIban(process.env.CRM_GUPITRAVEL_IBAN_ABANCA, "0170");
}

const headings = {
  pt: "Para pagamentos por transferência bancária, podes utilizar uma destas duas contas da GupiTravel, Lda.:",
  en: "For payments by bank transfer, you can use either of the following GupiTravel, Lda. accounts:",
  fr: "Pour les paiements par virement bancaire, tu peux utiliser l’un des deux comptes de GupiTravel, Lda. :",
};
export function agencyPaymentDetails(language: EmailLanguage) {
  const cgd = agencyIban("CGD"), abanca = agencyIban("ABANCA");
  if (!cgd || !abanca) return "";
  return headings[language] + "\nCGD (Caixa Geral de Depósitos) — IBAN: " + cgd + "\nABANCA — IBAN: " + abanca;
}

export const hasAgencyPaymentTemplate = (key: string) => ["precontract", "quote", "booking"].includes(key);
const placeholder = "{{dados_bancarios}}";

export function agencyPaymentTemplate(key: string, body: string) {
  if (!hasAgencyPaymentTemplate(key) || body.includes(placeholder)) return body;
  // The actual pre-contract template previously pointed to the CGD attachment.
  const legacy = /^[ \t]*IBAN\s*:\s*segue em anexo\.?[ \t]*\r?$/im;
  if (legacy.test(body)) return body.replace(legacy, placeholder);
  const signoff = /\n\s*\n(?=(?:Um abraço|Best wishes|À bientôt|Com os melhores cumprimentos|Kind regards|Cordialement)[,\s])/i;
  if (signoff.test(body)) return body.replace(signoff, "\n\n" + placeholder + "\n\n");
  return body.trimEnd() + "\n\n" + placeholder;
}

export function includesCurrentAgencyAccounts(body: string) {
  const cgd = agencyIban("CGD"), abanca = agencyIban("ABANCA");
  if (!cgd || !abanca) return false;
  const compact = body.replace(/\s/g, "").toUpperCase();
  return compact.includes(cgd.replace(/\s/g, "")) && compact.includes(abanca.replace(/\s/g, ""));
}
