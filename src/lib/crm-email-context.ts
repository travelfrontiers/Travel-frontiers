import { paymentScheduleLabel } from "./crm-finance";
import { CrmError, type crmConfig } from "./crm-office-api";
import { emailScopes, type EmailLanguage, type EmailScope } from "./crm-email-templates";
import { emailAddress } from "./crm-email-recipients";
import type { OfficeClient, Proposal, ProposalVersion } from "./crm-office-types";

export type EmailConfig = Awaited<ReturnType<typeof crmConfig>>;
export type EmailContact = { id: string; name: string; email: string | null };
export type EmailContext = {
  scope: EmailScope; id: string;
  client_id: string | null; lead_id: string | null; proposal_id: string | null; proposal_version: number | null; trip_id: string | null;
  recipient: string | null; contacts: EmailContact[]; language: EmailLanguage; fields: Record<string, string>;
  precontractFields?: Record<string, string>;
  firstPaymentRecorded?: boolean; archived: boolean; driveId: string | null; driveFileName: string | null; currentVersion: number | null; proposalStatus: Proposal["status"] | null;
};
export const validEmail = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 254 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value);

export function isEmailScope(value: unknown): value is EmailScope {
  return typeof value === "string" && emailScopes.some(scope => scope === value);
}

export async function emailRest<T>(config: EmailConfig, table: string, query: Record<string, string>, init?: RequestInit) {
  const response = await fetch(config.url + "/rest/v1/" + table + "?" + new URLSearchParams(query), {
    ...init, headers: { ...config.headers, ...init?.headers }, cache: "no-store",
  });
  if (!response.ok) throw new CrmError("Não foi possível consultar ou guardar o histórico de email.", 502);
  const body = await response.text();
  return (body ? JSON.parse(body) : undefined) as T;
}

async function row<T>(config: EmailConfig, table: string, id: string, select = "*") {
  const [item] = await emailRest<T[]>(config, table, { id: "eq." + id, select, limit: "1" });
  return item;
}

type Dossier = {
  full_name?: string; email?: string | null; language?: EmailLanguage; travel_period?: string | null;
  client_id: string | null; lead_id?: string | null; destination: string | null; reference?: string | null;
  departure_date: string | null; return_date: string | null; total_amount?: number | null; currency?: string;
  operator?: string | null; archived_at?: string | null; adults?: number | null; children_count?: number | null;
};
type Finance = { customer_received: number; customer_net: number; balance: number | null; next_due_on: string | null; currency: string; total_amount: number | null; applied_discount?: number | null };
type PaymentLine = { label: string; due_on: string; amount_remaining: number };
type Hotel = { title: string; booking?: { board?: string } | null };
type DriveFile = { drive_file_id: string; file_name: string };

export async function loadEmailContext(config: EmailConfig, scope: EmailScope, id: string, version?: number, includePrecontract = false) {
  let proposal: Proposal | undefined;
  let document: ProposalVersion | undefined;
  let source: Dossier;
  if (scope === "proposal") {
    proposal = await row<Proposal>(config, "crm_proposals", id);
    if (!proposal) throw new CrmError("A proposta já não existe.", 404);
    const [stored] = await emailRest<ProposalVersion[]>(config, "crm_proposal_versions", {
      proposal_id: "eq." + id, version: "eq." + (version ?? proposal.current_version), select: "*", limit: "1",
    });
    if (!stored) throw new CrmError("A versão da proposta já não existe.", 404);
    document = stored;
    source = { ...stored, client_id: proposal.client_id, lead_id: proposal.lead_id };
  } else {
    source = await row<Dossier>(config, scope === "lead" ? "crm_leads" : "crm_trips", id);
    if (!source) throw new CrmError("A ficha já não existe.", 404);
  }

  const tripId = scope === "trip" ? id : proposal?.trip_id ?? null;
  const [client, finance, hotels, driveFile, travelers] = await Promise.all([
    source.client_id ? row<OfficeClient>(config, "crm_clients", source.client_id, "id,full_name,email,language") : null,
    tripId ? emailRest<Finance[]>(config, "crm_trip_finance_overview", {
      trip_id: "eq." + tripId, select: "customer_received,customer_net,balance,next_due_on,currency,total_amount,applied_discount", limit: "1",
    }).then(result => result[0]) : null,
    tripId ? emailRest<Hotel[]>(config, "crm_trip_services", {
      trip_id: "eq." + tripId, service_type: "eq.accommodation", select: "title,booking", order: "sort_order.asc,id", limit: "5",
    }) : [],
    document?.document_id ? row<DriveFile>(config, "crm_drive_files", document.document_id, "drive_file_id,file_name") : null,
    tripId ? emailRest<{ client: Pick<OfficeClient, "id" | "full_name" | "email"> | null }[]>(config, "crm_trip_clients", {
      trip_id: "eq." + tripId, select: "client:crm_clients(id,full_name,email)", order: "client_id", limit: "30",
    }) : [],
  ]);
  type EmailService = { service_type: string; title: string; provider: string | null; starts_on: string | null;
    booking?: { status?: string; origin?: string; destination_airport?: string; flight_number?: string; departure_time?: string } | null };
  const [terms, services] = includePrecontract && tripId ? await Promise.all([
    emailRest<{ cancellation_terms: string | null }[]>(config, "crm_trip_precontract", {
      trip_id: "eq." + tripId, select: "cancellation_terms", limit: "1",
    }).then(entries => entries[0]?.cancellation_terms ?? "").catch(() => ""),
    emailRest<EmailService[]>(config, "crm_trip_services", {
      trip_id: "eq." + tripId, service_type: "in.(flight,insurance)", select: "service_type,title,provider,starts_on,booking",
      order: "starts_on.asc.nullslast,sort_order.asc,id", limit: "30",
    }).catch(() => []),
  ]) : ["", []] as const;
  const language = client?.language ?? source.language ?? "pt";
  const locale = { pt: "pt-PT", en: "en-GB", fr: "fr-FR" }[language];
  const dates = (date?: string | null) => date ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z")) : "";
  const money = (value?: number | null) => value == null ? "" : new Intl.NumberFormat(locale, { style: "currency", currency: source.currency || finance?.currency || "EUR" }).format(Number(value));
  const departure = dates(source.departure_date);
  const returning = dates(source.return_date);
  // Use plan amounts after payments and discounts, only for the same trip total and currency.
  const sameTotal = finance && source.total_amount != null && finance.total_amount != null &&
    Number(source.total_amount) === Number(finance.total_amount) && source.currency === finance.currency;
  const plan = includePrecontract && tripId && sameTotal && (!proposal || document?.version === proposal.current_version)
    ? await emailRest<PaymentLine[]>(config, "crm_payment_deadlines", {
      trip_id: "eq." + tripId, select: "label,due_on,amount_remaining", amount_remaining: "gt.0",
      order: "due_on.asc,sort_order.asc,id.asc", limit: "50",
    }).catch(() => []) : [];
  const payable = plan.map(item => `• ${paymentScheduleLabel(item.label)}: ${money(item.amount_remaining)}, até ${dates(item.due_on)}.`);
  const cents = (value: number) => Math.round(value * 100);
  const unplanned = finance?.balance == null ? 0 : cents(finance.balance) - plan.reduce((sum, item) => sum + cents(item.amount_remaining), 0);
  if (payable.length && unplanned > 0) payable.push(`• ${money(unplanned / 100)} sem prazo registado: {{prazo_restante}}.`);
  const accommodation: Hotel[] = hotels.length ? hotels : document?.imported?.services.filter(service => service.service_type === "accommodation") ?? [];
  const primaryEmail = [client?.email, source.email].find(emailAddress) ?? null;
  const contacts: EmailContact[] = travelers.flatMap(({ client: traveler }) => traveler ? [{
    id: traveler.id, name: traveler.full_name, email: emailAddress(traveler.email) ? traveler.email.toLowerCase() : null,
  }] : []);
  if (!contacts.length && (client || source.full_name || primaryEmail)) {
    contacts.push({ id: client?.id ?? id, name: client?.full_name || source.full_name || "", email: primaryEmail?.toLowerCase() ?? null });
  }
  const recipient = contacts.find(contact => contact.email === primaryEmail?.toLowerCase())?.email
    ?? contacts.find(contact => contact.email)?.email ?? null;
  const context: EmailContext = {
    scope, id, client_id: source.client_id, lead_id: scope === "lead" ? id : source.lead_id ?? null,
    proposal_id: proposal?.id ?? null, proposal_version: document?.version ?? null, trip_id: tripId,
    firstPaymentRecorded: Number(finance?.customer_received) > 0,
    archived: Boolean(source.archived_at || proposal?.status === "archived"), recipient, contacts, language,
    driveId: driveFile?.drive_file_id ?? null, driveFileName: driveFile?.file_name ?? null, currentVersion: proposal?.current_version ?? null,
    proposalStatus: proposal?.status ?? null,
    fields: {
      cliente: client?.full_name || source.full_name || "", destino: source.destination || "",
      periodo: departure && returning ? departure + " – " + returning : source.travel_period || departure || returning,
      partida: departure, regresso: returning, valor: money(source.total_amount),
      versao: document ? String(document.version) : "", validade: dates(document?.valid_until), operador: source.operator || "",
      referencia: source.reference || document?.imported?.reference || "",
      hotel_regime: accommodation.map(hotel => hotel.booking?.board ? `${hotel.title} · ${hotel.booking.board}` : hotel.title).join(" / "),
      plano_pagamentos: payable.join("\n"),
      pago: money(finance?.customer_net), saldo: money(finance?.balance), prazo: dates(finance?.next_due_on),
      condicoes: document?.conditions || "", incluido: document?.inclusions || "", excluido: document?.exclusions || "",
    },
  };
  if (includePrecontract && tripId) {
    const travelerCount = Number(source.adults ?? 0) + Number(source.children_count ?? 0);
    const total = Number.isInteger(travelerCount) && travelerCount > 0 ? String(travelerCount) : "";
    const relevant = services.filter(service => service.booking?.status !== "cancelled");
    const flights = relevant.filter(service => service.service_type === "flight").map(service => {
      const booking = service.booking;
      const route = [booking?.origin, booking?.destination_airport].filter(Boolean).join(" → ");
      return "• " + [booking?.flight_number || service.title, route, dates(service.starts_on), booking?.departure_time].filter(Boolean).join(" · ");
    }).join("\n");
    const insurance = relevant.filter(service => service.service_type === "insurance" &&
      service.booking?.status === "confirmed")
      .map(service => [service.title, service.provider].filter(Boolean).join(" · ")).join(" / ");
    const f = context.fields;
    context.precontractFields = {
      ...f,
      nome_cliente: f.cliente, valor_total: f.valor, localizador: f.referencia, numero_reserva: f.referencia,
      operador_turistico: f.operador, data_partida: f.partida, data_regresso: f.regresso,
      condicoes_pagamento: f.plano_pagamentos, calendario_pagamentos: f.plano_pagamentos,
      desconto: sameTotal && typeof finance?.applied_discount === "number" ? money(finance.applied_discount) : "",
      cancelamento: terms, datas_cancelamento: terms, datas_de_cancelamento: terms, condicoes_cancelamento: terms, condicoes_de_cancelamento: terms,
      viajantes: total, numero_viajantes: total, voos: flights, detalhes_voos: flights,
      seguro: insurance, seguro_contratado: insurance, hotel: f.hotel_regime, alojamento: f.hotel_regime,
      regime: accommodation.map(hotel => hotel.booking?.board).filter(Boolean).join(" / "),
    };
  }
  return context;
}

export function emailScopeFilter(context: EmailContext) {
  return { [context.scope + "_id"]: "eq." + context.id };
}
