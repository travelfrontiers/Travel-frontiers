import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type NextRequest } from "next/server";
import nodemailer from "nodemailer";
import { crmConfig, CrmError, failure, payload, privateJson, rows, rpc, uuid } from "@/lib/crm-office-api";
import { emailRest, emailScopeFilter, isEmailScope, loadEmailContext, type EmailConfig, type EmailContext } from "@/lib/crm-email-context";
import { archiveSentMessage, mailboxSettings, mailBodyLimit, smtpTransport, verifyMailbox, withInbox } from "@/lib/crm-mailbox";
import { baseEmailTemplate, emailAttachmentLabels, emailTemplates, missingEmailFields, type EmailAttachmentRole, type EmailTemplateKey } from "@/lib/crm-email-templates";
import { readStoredTemplates, saveStoredTemplate, validTemplate } from "@/lib/crm-email-template-store";
import { configuredQuoteDocuments, formatCrmEmail, quoteBodyWithLinks } from "@/lib/crm-email-signature";
import { agencyCopyAddress, maxEmailRecipients, parseEmailRecipients } from "@/lib/crm-email-recipients";
import { readBounded } from "@/lib/studio-request";
import { readPrecontractTemplate } from "@/lib/crm-precontract-email";
import { precontractDeliveryBody, precontractDocumentGroups } from "@/lib/crm-precontract-documents";

import { invoiceFile, invoiceLocked, invoiceOwner, invoiceTrip, verifyInvoiceBytes } from "@/lib/crm-invoice";
import { agencyPaymentDetails, agencyPaymentTemplate, hasAgencyPaymentTemplate, includesCurrentAgencyAccounts } from "@/lib/crm-agency-payment";
import { buildTravelSummary, eligibleTravelSummaryDocuments, type TravelSummaryService, type TravelSummaryDocument } from "@/lib/crm-travel-summary";
import { invoiceMessage } from "@/lib/crm-invoice-template";

export const runtime = "nodejs";
export const maxDuration = 60;

const maxUploadBytes = 4 * 1024 * 1024;
const maxAttachmentBytes = 3_800_000;
const roles = Object.keys(emailAttachmentLabels) as EmailAttachmentRole[];
const columns = "id,direction,state,template_key,occurred_at,subject,body,sender,recipient,cc,attachments,archive_state,proposal_version,internet_message_id";

type EmailRow = {
  id: string; direction: "in" | "out"; state: string; template_key: EmailTemplateKey | "invoice" | null;
  client_id: string | null; lead_id: string | null; proposal_id: string | null; proposal_version: number | null; trip_id: string | null;
  internet_message_id: string; recipient: string; sender: string; subject: string; occurred_at: string;
};

function verifyText(subject: unknown, body: unknown) {
  if (typeof subject !== "string" || !subject.trim() || subject.length > 240 || /[\r\n\u0000]/.test(subject) ||
      typeof body !== "string" || !body.trim() || body.length > mailBodyLimit || body.includes("\u0000")) {
    throw new CrmError("Revê o assunto e a mensagem.");
  }
  return { subject: subject.trim(), body: body.trim() };
}

async function contextFor(config: EmailConfig, scope: unknown, id: unknown, version: unknown, includePrecontract = false) {
  if (!isEmailScope(scope) || !uuid(id)) throw new CrmError("Ficha inválida.");
  if (version !== undefined && version !== null && (!Number.isInteger(version) || Number(version) < 1)) {
    throw new CrmError("Versão inválida.");
  }
  return loadEmailContext(config, scope, id, Number(version) || undefined, includePrecontract);
}

function templateFor(context: EmailContext, key: unknown) {
  if (!validTemplate(key) || !emailTemplates[key].scopes.includes(context.scope)) {
    throw new CrmError("Este modelo não está disponível nesta ficha.");
  }
  return key;
}

function associations(context: EmailContext) {
  return {
    client_id: context.client_id, lead_id: context.lead_id, proposal_id: context.proposal_id,
    proposal_version: context.proposal_version, trip_id: context.trip_id,
  };
}

export async function GET(request: NextRequest) {
  try {
    const config = await crmConfig(request);
    const params = request.nextUrl.searchParams;
    const context = await contextFor(config, params.get("scope"), params.get("id"), params.has("version") ? Number(params.get("version")) : undefined, params.get("view") !== "precontract-replies");
    if (params.get("view") === "precontract-replies") {
      if (context.scope !== "trip") throw new CrmError("Ficha inválida.");
      return privateJson(await precontractSummary(config, context));
    }
    const [history, stored, precontract] = await Promise.all([
      emailRest<EmailRow[]>(config, "crm_emails", {
        ...emailScopeFilter(context), select: columns, order: "occurred_at.desc,id", limit: "60",
      }),
      readStoredTemplates(config, context.language),
      context.scope === "lead" ? null : readPrecontractTemplate(config),
    ]);
    if (context.scope !== "lead") {
      context.fields.dados_bancarios = agencyPaymentDetails(context.language);
      const precontractLanguage = stored.some(entry => entry.template_key === "precontract") ? context.language : "pt";
      context.precontractFields = { ...(context.precontractFields ?? context.fields), dados_bancarios: agencyPaymentDetails(precontractLanguage) };
    }
    const quoteDocuments = configuredQuoteDocuments();
    const templates = Object.entries(emailTemplates).flatMap(([key, template]) => {
      if (key === "booking" && !context.firstPaymentRecorded) return [];
      if (!template.scopes.includes(context.scope) || key === "quote" && (context.currentVersion !== context.proposal_version || context.proposalStatus !== "draft" && context.proposalStatus !== "sent")) return [];
      const edited = stored.find(entry => entry.template_key === key);
      const copy = edited ?? (key === "precontract" ? precontract : baseEmailTemplate(key as EmailTemplateKey, context.language));
      if (!copy || key === "precontract" && !precontract) return [];
      const linkedQuote = key === "quote" && quoteDocuments;
      return [{ key, label: template.label + (key === "precontract" && !edited && context.language !== "pt" ? " (PT)" : ""),
        required: linkedQuote ? ["quote"] : template.required ?? [], subject: copy.subject, body: agencyPaymentTemplate(key, copy.body),
        ...(key === "precontract" && { precontractGroups: precontractDocumentGroups(precontract?.attachments ?? []) }) }];
    });
    if (params.get("travel_summary") === "1" && (context.scope !== "trip" || !context.trip_id)) throw new CrmError("Viagem inválida.");
    const travelSummary = params.get("travel_summary") === "1" && context.scope === "trip" && context.trip_id ? await (async () => {
      const tripId = context.trip_id!;
      if (invoiceLocked(await invoiceTrip(config,tripId))) throw new CrmError("Esta viagem está arquivada ou cancelada.",409);
      const [services, documents] = await Promise.all([
        rows<TravelSummaryService>(config, "crm_trip_services", new URLSearchParams({ trip_id: "eq." + tripId, service_type: "in.(flight,accommodation,transfer,insurance)", select: "service_type,title,starts_on,ends_on,booking", order: "starts_on.asc.nullslast,sort_order.asc,id" })),
        rows<TravelSummaryDocument>(config, "crm_drive_files", new URLSearchParams({ trip_id: "eq." + tripId, invoice_client_id: "is.null", mime_type: "eq.application/pdf", select: "id,trip_id,drive_file_id,file_name,mime_type,invoice_client_id", order: "created_at.desc,id" })),
      ]);
      return { ...buildTravelSummary(context.language, context.fields, services), documents: eligibleTravelSummaryDocuments(tripId, documents) };
    })() : null;
    return privateJson({ context, templates, history, quoteDocuments, driveClientId: process.env.GOOGLE_DRIVE_CLIENT_ID || null, ...(travelSummary && { travelSummary }) });
  } catch (error) { return failure(error); }
}

type Attachment = { filename: string; content: Buffer; contentType: string; role: EmailAttachmentRole };
async function attachmentsFrom(form: FormData) {
  let size = 0;
  const attachments: Attachment[] = [];
  for (const role of roles) for (const file of form.getAll("file_" + role)) {
    if (!(file instanceof File) || !file.size) continue;
    size += file.size;
    if (size > maxAttachmentBytes || attachments.length >= 10) throw new CrmError("Os anexos excedem o limite de 3,8 MB no total ou dez ficheiros.", 413);
    const content = Buffer.from(await file.arrayBuffer());
    const pdf = content.subarray(0, 5).toString("ascii") === "%PDF-";
    const jpeg = content.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    const png = content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (!pdf && (role !== "other" || !jpeg && !png)) throw new CrmError("Os anexos da proposta, FIN e condições de venda têm de ser PDFs válidos.");
    const contentType = pdf ? "application/pdf" : jpeg ? "image/jpeg" : "image/png";
    const filename = file.name.replace(/[\u0000-\u001f/\\]/g, "_").trim().slice(0, 180) || (pdf ? "Documento.pdf" : "Imagem");
    attachments.push({ filename, content, contentType, role });
  }
  return attachments;
}

async function verifiedPrecontractDocuments(config: EmailConfig) {
  const template = await readPrecontractTemplate(config);
  const groups = template && precontractDocumentGroups(template.attachments);
  if (!groups) throw new CrmError("O modelo tem documentos sem link aprovado. O email não foi enviado.", 503);
  await Promise.all(groups.flatMap(group => group.items.map(async item => {
    try {
      const file = await fetch(item.url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000) });
      if (!file.ok || !file.headers.get("content-type")?.startsWith("application/pdf")) throw new Error();
      const content = await readBounded(file.body, 4_000_000);
      if (content.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error();
    } catch { throw new CrmError("Documento indisponível: " + item.label + ". O email não foi enviado.", 503); }
  })));
  return groups;
}

async function invoiceAttachment(config: EmailConfig, context: EmailContext, form: FormData, recipients: string[]) {
  if (context.scope !== "trip" || form.get("copy_agency") === "true" || form.has("reply_id")) {
    throw new CrmError("Envia a fatura individualmente a partir da ficha de viagem.");
  }
  const trip = await invoiceTrip(config,context.id);
  if (invoiceLocked(trip)) throw new CrmError("Esta viagem está arquivada ou cancelada.",409);
  const owner = await invoiceOwner(config,trip,form.get("invoice_client_id"));
  if (!owner.email || recipients.length !== 1 || recipients[0] !== owner.email) {
    throw new CrmError("O email do cliente mudou ou não está preenchido. Atualiza e confirma o destinatário.",409);
  }
  const record = await invoiceFile(config,trip,form.get("invoice_id"),owner.id);
  const message = invoiceMessage(owner.full_name,trip.destination,trip.reference);
  const reviewed = form.get("body");
  if (form.get("subject") !== message.subject || typeof reviewed !== "string" || reviewed.replace(/\r\n/g,"\n") !== message.body) {
    throw new CrmError("Os dados da viagem ou do cliente mudaram. Atualiza a pré-visualização.",409);
  }
  const files = form.getAll("file_invoice");
  const file = files[0];
  if (files.length !== 1 || !(file instanceof File) || roles.some(role=>form.has("file_"+role))) {
    throw new CrmError("Anexa apenas a fatura selecionada.");
  }
  const content = Buffer.from(await file.arrayBuffer());
  verifyInvoiceBytes(record,content);
  const filename = record.file_name.replace(/[\u0000-\u001f/\\]/g,"_").trim().replace(/\.pdf$/i,"").slice(0,170)+".pdf";
  return { id:record.id, clientId:owner.id, message, attachment:{filename,content,contentType:"application/pdf",role:"other"} satisfies Attachment };
}

async function verifyTravelSummaryAttachments(config: EmailConfig, context: EmailContext, form: FormData, attachments: Attachment[]) {
  const manifest = form.getAll("summary_document");
  if (manifest.length !== attachments.length || new Set(manifest).size !== manifest.length ||
      attachments.some(item=>item.role!=="other") || form.get("copy_agency")==="true") {
    throw new CrmError("Revê os anexos do resumo antes de enviar.");
  }
  const ids = manifest.filter(value=>value!=="public-contact");
  if (ids.some(value=>!uuid(value))) throw new CrmError("Documento inválido.");
  const records = ids.length ? await rows<TravelSummaryDocument>(config,"crm_drive_files",new URLSearchParams({
    trip_id:"eq."+context.id,id:"in.("+ids.join(",")+")",invoice_client_id:"is.null",mime_type:"eq.application/pdf",
    select:"id,trip_id,drive_file_id,file_name,mime_type,invoice_client_id",order:"id.asc",
  })) : [];
  const eligible = eligibleTravelSummaryDocuments(context.id,records);
  for (const [index,value] of manifest.entries()) {
    const item = attachments[index];
    if (value==="public-contact") {
      if (item.contentType==="image/png" && item.filename==="Contacto-Travel-Frontiers.png") continue;
    } else {
      const row = eligible.find(doc=>doc.id===value);
      const filename = row?.file_name.replace(/[\u0000-\u001f/\\]/g,"_").trim().slice(0,180) || "Documento.pdf";
      if (row && item.contentType==="application/pdf" && item.filename===filename) continue;
    }
    throw new CrmError("Um documento mudou ou já não está disponível para os destinatários. Volta a selecionar os anexos.",409);
  }
}

async function send(config: EmailConfig, request: Request, type: string) {
  let form: FormData;
  try {
    const bytes = await readBounded(request.body, maxUploadBytes);
    form = await new Response(new Uint8Array(bytes), { headers: { "Content-Type": type } }).formData();
  } catch (error) {
    throw new CrmError("Não foi possível ler a mensagem. O pedido tem um limite de 4 MB.", error instanceof RangeError ? 413 : 400);
  }
  if (form.has("cc") || form.has("bcc")) throw new CrmError("Usa a opção de cópia para a GupiTravel.");
  const to = form.get("to");
  if (typeof to !== "string") throw new CrmError("Atualiza o CRM e confirma os destinatários antes de enviar.");
  const { addresses: recipients, invalid } = parseEmailRecipients(to);
  if (invalid || !recipients.length) throw new CrmError("Indica entre 1 e 30 destinatários com emails válidos.");
  const cc = form.get("copy_agency") === "true" && !recipients.includes(agencyCopyAddress) ? agencyCopyAddress : null;
  const id = form.get("operation_id");
  if (!uuid(id)) throw new CrmError("Pedido de envio inválido.");
  const context = await contextFor(config, form.get("scope"), form.get("id"), form.get("version") ? Number(form.get("version")) : undefined);
  const isInvoice = form.get("template") === "invoice";
  const key = isInvoice ? "invoice" : templateFor(context, form.get("template"));
  if (form.get("travel_summary") === "true") {
    const contacts = new Set(context.contacts.flatMap(contact => contact.email ? [contact.email.toLowerCase()] : []));
    if (context.scope !== "trip" || key !== "before_trip" || form.get("reviewed_summary") !== "true" || form.get("copy_agency") === "true" || cc || recipients.some(address => !contacts.has(address))) {
      throw new CrmError("Revê os documentos e seleciona apenas destinatários associados a esta viagem, sem cópias adicionais.");
    }
    if (invoiceLocked(await invoiceTrip(config,context.id))) throw new CrmError("Esta viagem está arquivada ou cancelada.",409);
  }
  const invoice = isInvoice ? await invoiceAttachment(config,context,form,recipients) : null;
  if (key === "booking" && !context.firstPaymentRecorded) throw new CrmError("Regista o primeiro pagamento do cliente antes do email pós-contratual.", 409);
  if (context.archived) throw new CrmError("Restaura a ficha antes de enviar.");
  const { subject, body } = invoice?.message ?? verifyText(form.get("subject"), form.get("body"));
  if (!invoice && missingEmailFields(subject + "\n" + body).length) throw new CrmError("Preenche os campos pendentes do modelo antes de enviar.");
  if (key === "precontract" && roles.some(role => role !== "other" && role !== "quote" && form.has("file_" + role))) {
    throw new CrmError("A FIN e as condições gerais já acompanham este modelo.");
  }
  const attachments = invoice ? [invoice.attachment] : await attachmentsFrom(form);
  if (form.get("travel_summary") === "true") await verifyTravelSummaryAttachments(config,context,form,attachments);
  const quoteDocuments = key === "quote" ? configuredQuoteDocuments() : null;
  const required = key === "invoice" ? undefined : quoteDocuments ? ["quote" as const] : emailTemplates[key].required;
  const missing = required?.filter(role => !attachments.some(file => file.role === role));
  if (missing?.length) throw new CrmError("Faltam anexos: " + missing.map(role => emailAttachmentLabels[role]).join(", ") + ".");
  const replyId = form.get("reply_id");
  let reply: EmailRow | undefined;
  if (replyId) {
    if (!uuid(replyId)) throw new CrmError("Resposta inválida.");
    [reply] = await emailRest<EmailRow[]>(config, "crm_emails", {
      ...emailScopeFilter(context), id: "eq." + replyId, select: "id,internet_message_id,sender,recipient,direction,state,proposal_version",
    });
    const replyAddresses = reply?.direction === "in" ? [reply.sender] : parseEmailRecipients(reply?.recipient ?? "").addresses;
    if (!reply || !replyAddresses.some(address => recipients.includes(address)) ||
      context.scope === "proposal" && reply.proposal_version !== context.proposal_version) {
      throw new CrmError("O email de referência não pertence a esta versão ou destinatário.");
    }
  }

  if (!reply && hasAgencyPaymentTemplate(key)) {
    if (!agencyPaymentDetails("pt")) throw new CrmError("Os dados bancários da GupiTravel estão indisponíveis. O email não foi enviado.", 503);
    if (!includesCurrentAgencyAccounts(body)) throw new CrmError("O email não inclui os dois IBAN atuais da GupiTravel. Atualiza o CRM e volta a rever o modelo antes do envio.", 409);
  }

  const signatureCid = `tf-signature-${id}@travelfrontiers.pt`;
  const messageLanguage = key === "precontract" || key === "invoice" ? "pt" : context.language;
  const precontractGroups = key === "precontract" ? await verifiedPrecontractDocuments(config) : null;
  const outgoingBody = key === "precontract" ? precontractDeliveryBody(body, messageLanguage) :
    quoteDocuments ? quoteBodyWithLinks(body, context.language) : body;
  const message = formatCrmEmail(outgoingBody, messageLanguage, quoteDocuments, signatureCid, precontractGroups);
  if ([...message.text].length > mailBodyLimit) throw new CrmError("Encurta a mensagem para incluir a assinatura e os links.");
  const signature = await readFile(join(process.cwd(), "public", "email-signature-inline.jpg")).catch(() => {
    throw new CrmError("Não foi possível incluir a assinatura. Tenta novamente.", 503);
  });
  const { user, smtp } = smtpTransport();
  const messageId = `<tf-${id}@${user.split("@").at(-1)}>`;
  const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, disableFileAccess: true, disableUrlAccess: true });
  const { message: raw } = await composer.sendMail({
    from: { name: "Tiago Ferreira · Travel Frontiers", address: user },
    to: recipients, ...(cc ? { cc } : {}), subject, ...message, messageId,
    ...(reply ? { inReplyTo: reply.internet_message_id, references: [reply.internet_message_id] } : {}),
    attachments: [
      { filename: "assinatura-travel-frontiers.jpg", content: signature, contentType: "image/jpeg",
        contentDisposition: "inline", cid: signatureCid },
      ...attachments.map(({ filename, content, contentType }) => ({ filename, content, contentType })),
    ],
  });

  const started = await rpc<boolean>(config, "crm_begin_email_send", { p_message: {
    ...associations(context), ...(invoice && { client_id: invoice.clientId }), id, template_key: reply ? null : key, internet_message_id: messageId,
    sender: user.toLowerCase(), recipient: recipients.join(", "), cc, subject, body: message.text,
    attachments: invoice ? [{ filename:invoice.attachment.filename, role:"invoice", invoice_id:invoice.id }] : attachments.map(({ filename, role }) => ({ filename, role })),
  } });
  if (!started) throw new CrmError("Este envio já foi registado. Atualiza o histórico e confirma o estado no Roundcube.", 409);

  let state: "sent" | "failed" | "uncertain" = "uncertain";
  try {
    const envelopeRecipients = cc ? [...recipients, cc] : recipients;
    const result = await smtp.sendMail({ raw, envelope: { from: user, to: envelopeRecipients } });
    const accepted = new Set(result.accepted.map(address => String(address).toLowerCase()));
    state = envelopeRecipients.every(address => accepted.has(address)) ? "sent" : "uncertain";
  } catch (error) {
    const code = (error as { code?: string }).code;
    state = code === "EAUTH" || code === "EENVELOPE" ? "failed" : "uncertain";
  } finally { smtp.close(); }
  try {
    await rpc(config, "crm_finish_email_send", { p_id: id, p_state: state });
  } catch {
    throw new CrmError("O estado do envio não pôde ser gravado. Confirma no Roundcube antes de tentares outro envio.", 502);
  }
  if (state !== "sent") throw new CrmError(state === "failed"
    ? "O servidor recusou o envio. Confirma a configuração da caixa de correio."
    : "O servidor não confirmou o envio para todos os destinatários. Verifica a pasta Enviados no Roundcube antes de repetir.", 502);

  const archived = await archiveSentMessage(raw as Buffer).catch(() => false);
  await emailRest(config, "crm_emails", { id: "eq." + id }, {
    method: "PATCH", body: JSON.stringify({ archive_state: archived ? "saved" : "unavailable" }),
  }).catch(() => {});
  return privateJson({ sent: true, archived, quoteSent: key === "quote" });
}

function sameDossier(message: EmailRow, context: EmailContext) {
  return (context.scope === "proposal" ? message.proposal_id : context.scope === "trip" ? message.trip_id : message.lead_id) === context.id;
}

const precontractFilter = { template_key: "eq.precontract" };
const syncColumns = "id,direction,state,template_key,internet_message_id,client_id,lead_id,proposal_id,proposal_version,trip_id,recipient,sender";

async function precontractSummary(config: EmailConfig, context: EmailContext) {
  const filter = { ...emailScopeFilter(context), ...precontractFilter };
  const [outbound, replies] = await Promise.all([
    emailRest<{ occurred_at: string }[]>(config, "crm_emails", { ...filter, direction: "eq.out", state: "eq.sent", select: "occurred_at", order: "occurred_at.desc,id", limit: "1" }),
    emailRest<EmailRow[]>(config, "crm_emails", { ...filter, direction: "eq.in", state: "eq.received", select: "id,sender,subject,body,occurred_at,attachments", order: "occurred_at.desc,id", limit: "20" }),
  ]);
  return { sentAt: outbound[0]?.occurred_at ?? null, replies };
}

// Automatic lookups only read bodies for verified replies to this trip's precontract thread.
async function syncPrecontract(config: EmailConfig, context: EmailContext) {
  if (context.scope !== "trip") throw new CrmError("Ficha inválida.");
  const filter = emailScopeFilter(context);
  const recent = { select: syncColumns, order: "occurred_at.desc,id", limit: "100" };
  const sent = await emailRest<EmailRow[]>(config, "crm_emails", {
    ...filter, ...precontractFilter, ...recent, direction: "eq.out", state: "eq.sent",
  });
  const recipients = [...new Set(sent.flatMap(m => parseEmailRecipients(m.recipient).addresses))].slice(0, maxEmailRecipients);
  if (!recipients.length) return precontractSummary(config, context);
  const recipientSet = new Set(recipients);
  const quoted = recipients.map(address => JSON.stringify(address)).join(",");
  const [inbound, outbound] = await Promise.all([
    emailRest<EmailRow[]>(config, "crm_emails", { ...recent, direction: "eq.in", sender: "in.(" + quoted + ")", limit: "500" }),
    emailRest<EmailRow[]>(config, "crm_emails", { ...recent, direction: "eq.out", recipient_addresses: "ov.{" + quoted + "}", limit: "500" }),
  ]);
  const known = new Map([...inbound, ...outbound, ...sent].map(m => [m.internet_message_id, m]));
  const to = mailboxSettings().auth.user.toLowerCase();
  await withInbox(recipients, async (candidates, read) => {
    let processed = 0;
    for (const message of [...candidates].reverse()) {
      if (processed >= 12) break;
      const previous = known.get(message.messageId);
      if (previous && (previous.direction !== "in" || !sameDossier(previous, context) || previous.template_key || previous.sender !== message.sender)) continue;
      const target = message.references.map(ref => known.get(ref)).find(Boolean);
      if (!target || !sameDossier(target, context) || target.template_key !== "precontract") continue;
      if (target.direction === "out" ? target.state !== "sent" || !parseEmailRecipients(target.recipient).addresses.includes(message.sender)
        : target.state !== "received" || !recipientSet.has(message.sender)) continue;
      processed++;
      if (previous) {
        const [updated] = await emailRest<EmailRow[]>(config, "crm_emails", {
          id: "eq." + previous.id, ...filter, direction: "eq.in", template_key: "is.null", select: syncColumns,
        }, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ template_key: "precontract" }) });
        if (updated) known.set(message.messageId, updated);
        continue;
      }
      const content = await read(message);
      const [created] = await emailRest<EmailRow[]>(config, "crm_emails", { on_conflict: "internet_message_id", select: syncColumns }, {
        method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify({
          ...associations(context), client_id: target.client_id ?? context.client_id,
          direction: "in", state: "received", template_key: "precontract", internet_message_id: message.messageId,
          mailbox_key: message.key, sender: message.sender, recipient: to, subject: message.subject,
          body: content.body, attachments: content.attachments, occurred_at: message.date,
        }),
      });
      if (created) known.set(message.messageId, created);
    }
  });
  return precontractSummary(config, context);
}

async function sync(config: EmailConfig, context: EmailContext, selected: unknown) {
  const select = syncColumns;
  const query = { select, order: "occurred_at.desc,id", limit: "500" };
  const dossierOutbound = await emailRest<EmailRow[]>(config, "crm_emails", { ...query, ...emailScopeFilter(context), direction: "eq.out" });
  const contactEmails = context.contacts.flatMap(contact => contact.email ? [contact.email] : []);
  const historicEmails = dossierOutbound.flatMap(message => parseEmailRecipients(message.recipient).addresses);
  const recipients = [...new Set([...contactEmails, ...historicEmails])].slice(0, maxEmailRecipients);
  if (!recipients.length) throw new CrmError("Adiciona um email válido à ficha ou envia uma mensagem antes de sincronizar.");
  const quoted = recipients.map(address => JSON.stringify(address)).join(",");
  const [outbound, inbound] = await Promise.all([
    emailRest<EmailRow[]>(config, "crm_emails", { ...query, direction: "eq.out", recipient_addresses: "ov.{" + quoted + "}" }),
    emailRest<EmailRow[]>(config, "crm_emails", { ...query, direction: "eq.in", sender: "in.(" + quoted + ")" }),
  ]);
  const known = new Map([...dossierOutbound, ...outbound, ...inbound].map(message => [message.internet_message_id, message]));
  const selectedKey = typeof selected === "string" && /^inbox:\d+:\d+$/.test(selected) ? selected : null;
  if (selected !== undefined && !selectedKey) throw new CrmError("Mensagem inválida.");
  const to = mailboxSettings().auth.user;
  return withInbox(recipients, async (candidates, read) => {
    const unmatched: { key: string; subject: string; date: string }[] = [];
    let imported = 0;
    let linkedSelection = false;
    for (const message of candidates) {
      if (known.has(message.messageId)) continue;
      const target = message.references.map(reference => known.get(reference)).find(Boolean);
      if (target && !sameDossier(target, context)) continue;
      if (!target && message.key !== selectedKey) {
        if (unmatched.length < 15) unmatched.push({ key: message.key, subject: message.subject, date: message.date });
        continue;
      }
      if (selectedKey ? message.key !== selectedKey : imported >= 8) continue;
      const content = await read(message);
      const links = target ? {
        client_id: target.client_id ?? context.client_id, lead_id: target.lead_id, proposal_id: target.proposal_id,
        proposal_version: target.proposal_version, trip_id: target.trip_id,
      } : associations(context);
      const [created] = await emailRest<EmailRow[]>(config, "crm_emails", { on_conflict: "internet_message_id", select }, {
        method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify({
          ...links, direction: "in", state: "received", template_key: target?.template_key === "precontract" ? "precontract" : null, internet_message_id: message.messageId,
          mailbox_key: message.key, sender: message.sender, recipient: to.toLowerCase(),
          subject: message.subject, body: content.body, attachments: content.attachments, occurred_at: message.date,
        }),
      });
      if (created) { known.set(message.messageId, created); imported++; }
      if (selectedKey) linkedSelection = true;
    }
    if (selectedKey && !linkedSelection) throw new CrmError("Esta mensagem já foi associada ou deixou de estar disponível.", 409);
    return privateJson({ imported, unmatched });
  });
}

export async function POST(request: NextRequest) {
  try {
    const config = await crmConfig(request);
    const type = request.headers.get("content-type") || "";
    if (type.startsWith("multipart/form-data;")) return await send(config, request, type);
    const data = await payload(request);
    if (data.action === "verify") return privateJson(await verifyMailbox());
    const context = await contextFor(config, data.scope, data.id, data.version);
    if (data.action === "sync-precontract") return privateJson(await syncPrecontract(config, context));
    if (data.action === "sync" || data.action === "link") return await sync(config, context, data.action === "link" ? data.mailbox_key ?? null : undefined);
    if (data.action === "template") {
      const key = templateFor(context, data.template);
      await saveStoredTemplate(config, key, context.language, data);
      return privateJson({ saved: true });
    }
    throw new CrmError("Ação inválida.");
  } catch (error) { return failure(error); }
}
