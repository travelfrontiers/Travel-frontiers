import type { EmailLanguage } from "./crm-email-templates";

// Deliberate public contact, already published as Travel Frontiers' WhatsApp link.
// Never put a private CRM document or access token in a QR code.
export const travelSummaryPublicContact = "https://wa.me/351918376604";
export const travelSummaryAttachmentLimit = 3_800_000;
export const travelSummaryFileLimit = 10;
export type TravelSummaryRole = "voucher" | "itinerary" | "insurance" | "other" | "qr";
export type TravelSummaryDocument = { id: string; trip_id: string; drive_file_id: string; file_name: string; mime_type: string; invoice_client_id?: string | null };
export type TravelSummaryService = {
  service_type: string; title: string; starts_on: string | null; ends_on: string | null;
  booking?: { status?: string; origin?: string; destination_airport?: string; flight_number?: string; departure_time?: string; arrival_time?: string; board?: string; city?: string } | null;
};

const copies = {
  pt: { summary: "Resumo da viagem", hello: "Olá!", intro: "Segue o resumo da tua viagem. Guarda este email para consultares a informação antes e durante a viagem.", destination: "Destino", period: "Datas", reference: "Referência", flights: "Voos", hotels: "Alojamentos", transfers: "Transferes", insurance: "Seguro", unconfirmed: "Por confirmar", confirmed: "Confirmado", noServices: "Ainda sem serviços registados para este resumo.", goodbye: "Se tiveres dúvidas, responde a este email ou contacta-me pela Travel Frontiers.", signoff: "Um abraço" },
  en: { summary: "Travel summary", hello: "Hello!", intro: "Here is your travel summary. Keep this email for reference before and during your trip.", destination: "Destination", period: "Dates", reference: "Reference", flights: "Flights", hotels: "Accommodation", transfers: "Transfers", insurance: "Insurance", unconfirmed: "To be confirmed", confirmed: "Confirmed", noServices: "No services have been recorded for this summary yet.", goodbye: "If you have any questions, reply to this email or contact me through Travel Frontiers.", signoff: "Best wishes" },
  fr: { summary: "Récapitulatif du voyage", hello: "Bonjour !", intro: "Voici le récapitulatif de ton voyage. Conserve cet e-mail pour le consulter avant et pendant ton séjour.", destination: "Destination", period: "Dates", reference: "Référence", flights: "Vols", hotels: "Hébergements", transfers: "Transferts", insurance: "Assurance", unconfirmed: "À confirmer", confirmed: "Confirmé", noServices: "Aucun service n’a encore été enregistré pour ce récapitulatif.", goodbye: "Si tu as des questions, réponds à cet e-mail ou contacte-moi via Travel Frontiers.", signoff: "À bientôt" },
} as const;

function clean(value?: string | null) { return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 240) : ""; }
function day(value: string | null, language: EmailLanguage) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) return "";
  return new Intl.DateTimeFormat({ pt: "pt-PT", en: "en-GB", fr: "fr-FR" }[language], { dateStyle: "medium", timeZone: "UTC" }).format(date);
}
function timedate(value: string | null, time: string | undefined, language: EmailLanguage) { return [day(value, language), /^([01]\d|2[0-3]):[0-5]\d$/.test(time || "") ? time : ""].filter(Boolean).join(" "); }

export function buildTravelSummary(language: EmailLanguage, fields: Record<string, string>, services: readonly TravelSummaryService[]) {
  const copy = copies[language];
  const destination = clean(fields.destino);
  const facts = [[copy.destination, destination], [copy.period, clean(fields.periodo)], [copy.reference, clean(fields.referencia)]]
    .filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
  const groups = [["flight", copy.flights], ["accommodation", copy.hotels], ["transfer", copy.transfers], ["insurance", copy.insurance]] as const;
  const sections = groups.flatMap(([kind,label]) => {
    const entries = services.filter(service => service.service_type === kind && service.booking?.status !== "cancelled").map(service => {
      const booking = service.booking;
      const status = booking?.status === "confirmed" ? copy.confirmed : copy.unconfirmed;
      const interval = kind === "flight" ? [timedate(service.starts_on, booking?.departure_time,language),timedate(service.ends_on, booking?.arrival_time,language)].filter(Boolean).join(" → ") :
        [day(service.starts_on,language), day(service.ends_on,language)].filter(Boolean).join(" – ");
      const route = [clean(booking?.origin),clean(booking?.destination_airport)].filter(Boolean).join(" → ");
      const name = kind === "flight" ? [clean(booking?.flight_number),route].filter(Boolean).join(" · ") || clean(service.title) : clean(service.title);
      if (!name) return "";
      return "• " + [name,kind === "accommodation" ? clean(booking?.city) : "",kind === "accommodation" ? clean(booking?.board) : "",interval,status].filter(Boolean).join(" · ");
    }).filter(Boolean);
    return entries.length ? [label + "\n" + entries.join("\n")] : [];
  });
  return {
    subject: [copy.summary, destination.slice(0, 180)].filter(Boolean).join(" · "),
    body: [copy.hello, copy.intro, facts.join("\n"), sections.length ? sections.join("\n\n") : copy.noServices, copy.goodbye, copy.signoff + ",\nTiago Ferreira\nTravel Frontiers"].filter(Boolean).join("\n\n"),
  };
}

// Only the current trip's own, unassigned PDFs. Block common sensitive document types;
// filenames cannot prove audience suitability, so require review before sending too.
export function eligibleTravelSummaryDocuments(tripId: string, documents: readonly TravelSummaryDocument[]) {
  const risky = /(?:^|[^a-z])(?:fa(?:c)?turas?|invoices?|passaport[eo]s?|passports?|pass[ée]ports?|cart[aã]o\s+(?:de\s+)?cidad[aã]o|identity|identidade|nif|intern[oa]|internal|commission|comiss[aã]o|supplier|fornecedor|netto|net|or[çc]amento|proposta|quote|comprovativo)(?:[^a-z]|$)/i;
  return documents.filter(doc => doc.trip_id === tripId && !doc.invoice_client_id && doc.mime_type === "application/pdf" &&
    /^nas_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(doc.drive_file_id) && !risky.test(doc.file_name));
}
export function travelSummaryAttachmentFits(files: readonly { size: number }[]) {
  return files.length <= travelSummaryFileLimit && files.every(file => Number.isSafeInteger(file.size) && file.size > 0) &&
    files.reduce((total,file)=>total+file.size,0)<=travelSummaryAttachmentLimit;
}
