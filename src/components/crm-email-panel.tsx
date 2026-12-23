"use client";

import {scheduleCrmRead} from "./crm-read";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { emailAttachmentLabels, fillEmailTemplate, missingEmailFields, type EmailAttachmentRole, type EmailScope, type EmailTemplateKey } from "@/lib/crm-email-templates";
import { emailSignatureImage, emailSignatureName, quoteBodyWithLinks, quoteDocumentItems, type QuoteDocumentLinks } from "@/lib/crm-email-signature";
import { agencyCopyAddress, parseEmailRecipients } from "@/lib/crm-email-recipients";
import type { EmailContext } from "@/lib/crm-email-context";
import { officeButton as button, officeInput as input, officeSecondary as secondary, type AuthorizedFetch } from "@/lib/crm-office-types";
import { downloadCrmDrivePdf, loadGoogle } from "@/lib/crm-drive-client";
import { downloadNasFile, isNasFile } from "@/lib/crm-nas-client";
import { travelSummaryPublicContact, type TravelSummaryDocument, type TravelSummaryRole } from "@/lib/crm-travel-summary";
import { precontractBodyWithFields } from "@/lib/crm-precontract-fields";
import { documentationFields, precontractDeliveryBody, precontractDocumentationBody, precontractInsuranceNote, type PrecontractDocumentGroups } from "@/lib/crm-precontract-documents";

export type CrmEmailMessage = {
  id: string; direction: "in" | "out"; state: string; occurred_at: string;
  sender: string; recipient: string; cc: string | null; subject: string; body: string;
  attachments: { filename: string; share_id?: string }[]; proposal_version: number | null;
};
type Template = { key: EmailTemplateKey; label: string; subject: string; body: string; required: EmailAttachmentRole[]; precontractGroups?: PrecontractDocumentGroups | null };
type SharedDocument = {id:string;document_id:string;role:Exclude<TravelSummaryRole,"qr">;file_name:string;expires_on:string;created_at:string;revoked_at:string|null;};
type EmailData = { context: EmailContext; templates: Template[]; history: CrmEmailMessage[]; quoteDocuments: QuoteDocumentLinks | null; driveClientId: string | null; travelSummary?: { subject: string; body: string; documents: TravelSummaryDocument[]; expiresOn:string|null; shares:SharedDocument[] } };
type Candidate = { key: string; subject: string; date: string };
type Draft = { template: Template; subject: string; body: string; operationId: string; to: string; copyAgency: boolean; reply?: CrmEmailMessage };
const states: Record<string, string> = { sent: "Enviado", received: "Recebido", sending: "Envio pendente de confirmação", uncertain: "Confirma a entrega no Roundcube", failed: "Falhou" };
const languageNames = { pt: "Português", en: "Inglês", fr: "Francês" };
const summaryRoles: Record<Exclude<TravelSummaryRole,"qr">, string> = { voucher: "Voucher", itinerary: "Roteiro", insurance: "Apólice / seguro", other: "Outro documento da viagem" };
type SummaryFile = { id: string; role: Exclude<TravelSummaryRole,"qr">; file: File; share?: {id:string;token:string} };
const shareMax=20*1024*1024,shareTotal=60*1024*1024;
const roles = Object.keys(emailAttachmentLabels) as EmailAttachmentRole[];
const formatDate = (date: string) => new Date(date).toLocaleString("pt-PT");

export default function CrmEmailPanel({ authorizedFetch, scope, id, version, suggestedPdf, recipientRevision, shortcut, onSent, onAcceptReply }: {
  authorizedFetch: AuthorizedFetch; scope: EmailScope; id: string; version?: number; suggestedPdf?: File | null; recipientRevision?: string;
  shortcut?: "precontract" | "booking" | "travel_summary";
  onSent?: (quoteSent: boolean) => Promise<void>; onAcceptReply?: (message: CrmEmailMessage) => void;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<EmailData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [model, setModel] = useState<Template | null>(null);
  const [attachments, setAttachments] = useState<Partial<Record<EmailAttachmentRole, File[]>>>({});
  const summaryMode = shortcut === "travel_summary";
  const [summaryFiles,setSummaryFiles] = useState<SummaryFile[]>([]);
  const [summaryDocId,setSummaryDocId] = useState("");
  const [summaryRole,setSummaryRole] = useState<Exclude<TravelSummaryRole,"qr">>("voucher");
  const [summaryReviewed,setSummaryReviewed] = useState("");
  const [unmatched, setUnmatched] = useState<Candidate[]>([]);
  const [driveReady, setDriveReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    const query = new URLSearchParams({ scope, id, ...(version ? { version: String(version) } : {}), ...(summaryMode ? { travel_summary: "1" } : {}) });
    const response = await authorizedFetch("/api/crm/email?" + query);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setData(result);
    return result as EmailData;
  }, [authorizedFetch, scope, id, version, summaryMode]);

  useEffect(() => {
    if (open && !shortcut) return scheduleCrmRead(()=>load().catch(cause => setError(cause.message)));
  }, [open, load, recipientRevision, shortcut]);
  const nasDocument = Boolean(data?.context.driveId && isNasFile(data.context.driveId));
  const canDownload = Boolean(data?.context.driveId && (nasDocument || data.driveClientId));
  useEffect(() => {
    if (nasDocument) return;
    if (canDownload) void loadGoogle().then(() => setDriveReady(true), () => setDriveReady(false));
  }, [canDownload,nasDocument]);

  function recipientsFor(current: EmailData | null) {
    return [...new Set(current?.context.contacts.flatMap(contact => contact.email ? [contact.email] : []) ?? [])].join(", ");
  }
  const suggestedRecipients = recipientsFor(data);
  function compose(template: Template, reply?: CrmEmailMessage, recipients?: Pick<Draft, "to" | "copyAgency">, contextData = data) {
    if (!contextData) return;
    const suggestedRecipients = recipientsFor(contextData);
    setModel(null);
    setError("");
    if (summaryMode) {
      const summary = contextData.travelSummary;
      if (!summary) throw new Error("Não foi possível preparar o resumo da viagem.");
      // Do not change the stored before-trip model. This is a separate editable draft.
      setDraft({ template, operationId: crypto.randomUUID(), to: "", copyAgency: false, subject: summary.subject, body: summary.body });
      setAttachments({}); setSummaryFiles([]); setSummaryDocId(""); setSummaryRole("voucher"); setSummaryReviewed("");
      return;
    }
    const precontract = template.key === "precontract" && !reply;
    const language = template.label.endsWith(" (PT)") ? "pt" : contextData.context.language;
    const fields = precontract ? { ...(contextData.context.precontractFields ?? contextData.context.fields), ...documentationFields(language) } : contextData.context.fields;
    const templateBody = precontract ? precontractDeliveryBody(precontractBodyWithFields(
      precontractDocumentationBody(template.body, language), fields, language), language) : template.body;
    setDraft({
      template, operationId: crypto.randomUUID(), reply,
      copyAgency: recipients?.copyAgency ?? false,
      to: recipients?.to ?? (reply ? reply.sender : suggestedRecipients),
      subject: reply ? ( /^re:/i.test(reply.subject) ? reply.subject : "Re: " + reply.subject).slice(0, 240) : fillEmailTemplate(template.subject, fields),
      body: reply ? "" : fillEmailTemplate(template.key === "quote" && contextData.quoteDocuments ? quoteBodyWithLinks(templateBody, contextData.context.language) : templateBody, fields),
    });
    setAttachments(template.key === "quote" && suggestedPdf ? { quote: [suggestedPdf] } : {});
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível concluir a operação."); }
    finally { setBusy(false); }
  }
  async function request(body: object | FormData) {
    const isForm = body instanceof FormData;
    const response = await authorizedFetch("/api/crm/email", {
      method: "POST", ...(isForm ? { body } : {
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope, id, version, ...body }),
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Não foi possível concluir a operação.");
    return result;
  }
  async function addSummaryDocument() {
    const entry = data?.travelSummary?.documents.find(doc => doc.id === summaryDocId);
    if (!entry || entry.trip_id !== id || summaryFiles.some(item=>item.id===entry.id)) return;
    await run(async()=>{
      const file = await downloadNasFile(authorizedFetch, entry.drive_file_id, shareMax);
      if (file.type !== "application/pdf" || await file.slice(0,5).text() !== "%PDF-") throw new Error("O documento já não é um PDF válido.");
      const candidate = [...summaryFiles, { id: entry.id, role: summaryRole, file }];
      if (candidate.length>10||candidate.reduce((sum,item)=>sum+item.file.size,0)>shareTotal) throw new Error("Seleciona no máximo dez documentos, até 60 MB no total.");
      setSummaryFiles(candidate); setSummaryDocId(""); setSummaryReviewed("");
    });
  }
  async function shareRequest(body:object){
    const response=await authorizedFetch("/api/crm/travel-document-shares",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const result=await response.json();if(!response.ok)throw new Error(result.error||"Não foi possível preparar a ligação do documento.");return result;
  }
  async function prepareSummaryShare(item:SummaryFile,operationId:string){
    if(item.share)return item.share;
    const digest=await crypto.subtle.digest("SHA-256",await item.file.arrayBuffer());
    const sha256=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
    const grant=await shareRequest({action:"prepare",tripId:id,documentId:item.id,operationId,role:item.role,size:item.file.size,sha256});
    const url=new URL(grant.uploadUrl);
    const supabase=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL||"");
    if(url.origin!==supabase.origin||url.protocol!=="https:"||!url.pathname.startsWith("/storage/v1/object/upload/sign/crm-travel-document-shares/")||!url.searchParams.get("token"))throw new Error("Ligação privada inválida.");
    const body=new FormData();body.append("cacheControl","0");body.append("",item.file);
    const upload=await fetch(url,{method:"PUT",body,headers:{"x-upsert":"false"},credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(120000)});
    if(!upload.ok)throw new Error("Não foi possível guardar a cópia privada. Nenhum email foi enviado.");
    const share={id:grant.id as string,token:grant.token as string};
    setSummaryFiles(files=>files.map(file=>file.id===item.id?{...file,share}:file));
    return share;
  }
  function previewSummaryFile(file: File) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a"); link.href=url; link.target="_blank"; link.rel="noopener noreferrer"; link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),60_000);
  }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !selectedRecipients.addresses.length || selectedRecipients.invalid || oversized || summaryMode && (!summaryReviewValid || !summaryRecipientsValid || (summaryFiles.length>0&&!data?.travelSummary?.expiresOn))) return;
    await run(async () => {
      const form = new FormData();
      for (const [key, value] of Object.entries({
        id, scope, version: version ? String(version) : "", template: draft.template.key, operation_id: draft.operationId,
        subject: draft.subject, body: draft.body, reply_id: draft.reply?.id || "", to: draft.to, copy_agency: String(draft.copyAgency),
      })) form.set(key, value);
      for (const role of roles) for (const file of attachments[role] ?? []) form.append("file_" + role, file);
      if (summaryMode) {
        form.set("travel_summary","true"); form.set("reviewed_summary","true");
        for (const item of summaryFiles) { const share=await prepareSummaryShare(item,draft.operationId); form.append("summary_document",JSON.stringify(share)); }
      }
      const result = await request(form).catch(async cause => { await load().catch(() => {}); throw cause; });
      setDraft(null);
      setAttachments({}); setSummaryFiles([]); setSummaryReviewed("");
      const sentNotice = result.archived ? "Email enviado e guardado na pasta de enviados do Roundcube."
          : "Email enviado. O histórico está no CRM. Não foi possível guardar uma cópia na pasta de enviados do Roundcube.";
      setNotice(sentNotice);
      try { await load(); await onSent?.(result.quoteSent === true); }
      catch { setNotice(sentNotice + " Atualiza a ficha para veres o histórico mais recente."); }
    });
  }
  async function sync(candidate?: Candidate) {
    await run(async () => {
      const result = await request(candidate ? { action: "link", mailbox_key: candidate.key } : { action: "sync" });
      setUnmatched(result.unmatched);
      await load();
      setNotice(result.imported ? `${result.imported} email(s) associado(s) à ficha.` : "Sem novas respostas associadas.");
    });
  }
  const selectedRecipients = parseEmailRecipients(draft?.to ?? "");
  const canSync = Boolean(data?.context.recipient || data?.history.some(message => message.direction === "out"));
  const missing = draft ? missingEmailFields(draft.subject + "\n" + draft.body) : [];
  const missingAttachments = draft?.template.required.filter(role => !attachments[role]?.length) ?? [];
  const allFiles = Object.values(attachments).flat();
  const summaryRecipientsValid = selectedRecipients.addresses.every(address=>data?.context.contacts.some(contact=>contact.email===address));
  const summaryReviewKey = draft ? JSON.stringify([id,draft.to,draft.subject,draft.body,summaryFiles.map(item=>[item.id,item.role,item.file.size])]) : "";
  const summaryReviewValid = Boolean(summaryReviewKey && summaryReviewed===summaryReviewKey);
  const oversized = summaryMode ? summaryFiles.length>10||summaryFiles.reduce((sum,item)=>sum+item.file.size,0)>shareTotal : allFiles.length > 10 || allFiles.reduce((sum, file) => sum + file.size, 0) > 3_800_000;

  return <section className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <button type="button" aria-expanded={open} className="w-full text-left font-semibold text-slate-900" disabled={busy} onClick={() => {
      if (open || !shortcut || draft) { setOpen(!open); return; }
      setOpen(true);
      void run(async () => {
        const current = await load();
        const template = current.templates.find(item => item.key === (summaryMode ? "before_trip" : shortcut));
        if (!template) throw new Error("Este modelo ainda não está disponível para esta viagem.");
        compose(shortcut === "precontract" ? { ...template, required: ["quote"] } : template, undefined, undefined, current);
      });
    }}>
      {shortcut === "precontract" ? "Rever email pré-contratual" : shortcut === "booking" ? "Rever email pós-contratual" : summaryMode ? "Preparar email de viagem" : "Email e modelos"} <span aria-hidden="true" className="float-right">{open ? "−" : "+"}</span>
    </button>
    {open && <>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm font-medium text-slate-700">{notice}</p>}
      {!data && (error ? <button type="button" className={secondary} onClick={() => void run(async () => { const current = await load(); if (summaryMode) { const template = current.templates.find(item=>item.key==="before_trip"); if (!template) throw new Error("O modelo de pré-viagem não está disponível."); compose(template,undefined,undefined,current); } })}>Tentar novamente</button> : <p role="status" className="text-sm">A carregar emails…</p>)}
      {data && <>
        {!summaryMode && <><div className="flex flex-wrap items-end gap-3">
          <label className="grow text-sm">Modelo em {languageNames[data.context.language]}
            <select className={input} value={draft?.template.key || ""} disabled={busy} onChange={event => {
              const template = data.templates.find(item => item.key === event.target.value);
              if (template && (!draft || window.confirm("Substituir o rascunho atual pelo novo modelo?"))) compose(template);
            }}>
              <option value="" disabled>Escolhe um modelo</option>
              {data.templates.filter(template => !shortcut || template.key === shortcut).map(template => <option key={template.key} value={template.key}>{template.label}</option>)}
            </select>
          </label>
          <button type="button" className={secondary} disabled={busy || !canSync} onClick={() => void sync()}>Sincronizar respostas</button>
        </div>
        <button type="button" className="text-xs text-slate-600 underline" disabled={busy} onClick={() => void run(async () => {
          const { smtp, imap } = await request({ action: "verify" });
          setNotice(`Envio SMTP: ${smtp ? "ligado" : "indisponível"}. Receção IMAP: ${imap ? "ligada" : "indisponível"}.`);
        })}>Verificar ligação ao Roundcube</button></>}
        {summaryMode && <><p className="text-sm text-slate-600">Revê o resumo e os destinatários desta viagem. O email só é enviado quando confirmares.</p>{!draft && <button type="button" className={secondary} disabled={busy} onClick={()=>void run(async()=>{const current=await load();const template=current.templates.find(item=>item.key==="before_trip");if(!template)throw new Error("O modelo de pré-viagem não está disponível.");compose(template,undefined,undefined,current);})}>Preparar novo resumo</button>}</>}
        {summaryMode&&Boolean(data.travelSummary?.shares?.length)&&<details className="rounded-xl border border-slate-200 p-3">
          <summary className="cursor-pointer font-semibold">Gerir ligações de documentos ({data.travelSummary!.shares.length})</summary>
          <ul className="divide-y divide-slate-200 text-sm">{data.travelSummary!.shares.map(share=><li key={share.id} className="flex flex-wrap items-center gap-2 py-2"><span className="grow break-all">{summaryRoles[share.role]} · {share.file_name} · até {share.expires_on.split("-").reverse().join("/")}{share.revoked_at?" · Revogada":""}</span>{!share.revoked_at&&<button type="button" className="underline text-red-700" disabled={busy} onClick={()=>{if(window.confirm("Revogar esta ligação? O PDF original fica no NAS."))void run(async()=>{await shareRequest({action:"revoke",tripId:id,id:share.id});await load();setNotice("Ligação revogada.");});}}>Revogar</button>}</li>)}</ul>
        </details>}
        {!summaryMode && !data.context.recipient && <p className="text-sm text-slate-600">Podes indicar os destinatários manualmente no rascunho.</p>}
        {draft && !model && <form className="space-y-3" onSubmit={send}>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Destinatários</legend>
            {!draft.reply && data.context.contacts.map(contact => <label key={contact.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 shrink-0 appearance-auto" disabled={busy || !contact.email}
                checked={Boolean(contact.email && selectedRecipients.addresses.includes(contact.email))}
                onChange={event => {
                  if (!contact.email) return;
                  const entries = draft.to.split(/[,;\n]+/).map(value => value.trim()).filter(Boolean);
                  const to = event.currentTarget.checked ? [...entries, contact.email] : entries.filter(address => address.toLowerCase() !== contact.email);
                  setDraft({ ...draft, to: to.join(", ") });
                }} />
              <span>{contact.name || contact.email} {contact.email ? <span className="text-slate-600">· {contact.email}</span> : <span className="text-slate-600">· sem email na ficha</span>}</span>
            </label>)}
            {draft.reply && <p className="text-sm">Em resposta a «{draft.reply.subject}»</p>}
            <label className="block text-sm">Para
              <textarea required rows={2} maxLength={7680} className={input} value={draft.to} disabled={busy}
                onChange={event => setDraft({ ...draft, to: event.currentTarget.value })} />
            </label>
            <p className="text-xs text-slate-600">{summaryMode ? "Escolhe apenas os clientes associados a esta viagem. Atualiza os contactos na ficha antes de acrescentar outro endereço." : "Podes acrescentar ou retirar endereços. Separa-os por vírgulas ou por linhas."}</p>
            {!draft.reply && suggestedRecipients && draft.to !== suggestedRecipients &&
              <button type="button" className="text-sm underline" disabled={busy} onClick={() => setDraft({ ...draft, to: suggestedRecipients })}>
                Usar emails dos clientes associados
              </button>}
            {selectedRecipients.invalid && <p role="alert" className="text-sm text-red-700">Revê os endereços. O limite é de 30 destinatários.</p>}
            {summaryMode && !summaryRecipientsValid && <p role="alert" className="text-sm text-red-700">O resumo de viagem só pode ser enviado aos clientes associados.</p>}
            {!summaryMode && <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 shrink-0 appearance-auto" checked={draft.copyAgency} disabled={busy}
                onChange={event => setDraft({ ...draft, copyAgency: event.currentTarget.checked })} />
              Enviar cópia para {agencyCopyAddress}
            </label>}
          </fieldset>
          <label className="block text-sm">Assunto<input required maxLength={240} className={input} disabled={busy} value={draft.subject} onChange={event => setDraft({ ...draft, subject: event.target.value })} /></label>
          <label className="block text-sm">Mensagem<textarea required maxLength={24000} rows={12} className={input} disabled={busy} value={draft.body} onChange={event => setDraft({ ...draft, body: event.target.value })} /></label>
          <div className="space-y-2">
            <p className="text-sm font-semibold">Assinatura</p>
            {/* The same remote image is used by email clients. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={emailSignatureImage} alt={emailSignatureName} width={600} className="h-auto max-w-full" />
            {draft.template.key === "quote" && quoteDocumentItems(data.context.language, data.quoteDocuments).map(({ label, url }) =>
              <a className="block text-sm underline" key={url} href={url} target="_blank" rel="noreferrer">{label}</a>)}
          </div>
          {draft.template.key === "precontract" && !draft.reply && <div className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
            <p className="font-semibold">Documentos com link próprio</p>
            <p>O orçamento é enviado em anexo. Revê os requisitos de documentação antes de enviar.</p>
            {draft.template.precontractGroups?.map(group => <section key={group.id}>
              <p className="mt-2 font-semibold">{group.title}</p>
              <ul className="list-disc pl-5">{group.items.map(item => <li key={item.slug}>
                <a className="underline" href={item.url} target="_blank" rel="noreferrer">{item.label}</a>
              </li>)}</ul>
              {group.id === "insurance" && <p className="text-xs text-slate-600">{precontractInsuranceNote}</p>}
            </section>)}
            {!draft.template.precontractGroups && <p role="alert" className="text-red-700">Há documentos do modelo sem link disponível.</p>}
          </div>}
          {summaryMode ? <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
            <legend className="text-sm font-semibold">Documentos da viagem · QR code + ligação</legend>
            <p className="text-xs text-slate-600">Seleciona apenas PDFs apropriados para todos os destinatários. Faturas e documentos identificados como pessoais ou internos não estão disponíveis nesta lista. Os PDFs não seguem em anexo. É guardada uma cópia privada, acessível através da ligação ou do QR code. Quem tiver a ligação pode consultar o ficheiro.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-sm">Tipo de documento<select className={input} value={summaryRole} disabled={busy} onChange={event=>setSummaryRole(event.target.value as Exclude<TravelSummaryRole,"qr">)}>{Object.entries(summaryRoles).map(([role,label])=><option key={role} value={role}>{label}</option>)}</select></label>
              <label className="text-sm">Documento guardado na viagem<select className={input} value={summaryDocId} disabled={busy} onChange={event=>setSummaryDocId(event.target.value)}><option value="">Seleciona um PDF</option>{data.travelSummary?.documents.filter(doc=>!summaryFiles.some(item=>item.id===doc.id)).map(doc=><option key={doc.id} value={doc.id}>{doc.file_name}</option>)}</select></label>
            </div>
            <button type="button" className={secondary} disabled={busy||!summaryDocId} onClick={()=>void addSummaryDocument()}>Adicionar QR code do documento</button>
            {!data.travelSummary?.documents.length && <p className="text-xs text-slate-600">Sem PDFs disponíveis. Guarda primeiro o voucher, o roteiro ou a apólice em Documentos.</p>}
            {data.travelSummary?.expiresOn?<p className="text-xs text-slate-600">Ligações válidas até {data.travelSummary.expiresOn.split("-").reverse().join("/")} (um mês após o regresso), com revogação antecipada. Até 20 MB por PDF e 60 MB no total.</p>:<p className="text-sm text-orange-800">Define a data de regresso para gerar ligações.</p>}
            <p className="text-xs">O email inclui também uma <a className="underline" href={travelSummaryPublicContact} target="_blank" rel="noreferrer">ligação direta ao WhatsApp</a>.</p>
            {summaryFiles.length>0&&<ul className="divide-y divide-slate-200 text-sm">{summaryFiles.map(item=><li key={item.id} className="flex flex-wrap items-center gap-2 py-2"><span className="min-w-0 grow break-all"><strong>{summaryRoles[item.role]} · QR + ligação</strong> · {item.file.name} ({Math.ceil(item.file.size/1024)} KB)</span><button type="button" className="underline" disabled={busy} onClick={()=>previewSummaryFile(item.file)}>Pré-visualizar</button><button type="button" className="underline text-red-700" disabled={busy} onClick={()=>{setSummaryFiles(files=>files.filter(file=>file.id!==item.id));setSummaryReviewed("");}}>Retirar</button></li>)}</ul>}
            <p className="text-xs text-slate-600">{summaryFiles.length} documento(s) · {(summaryFiles.reduce((sum,item)=>sum+item.file.size,0)/1_000_000).toFixed(2)} MB. Os PDFs não seguem em anexo.</p>
            {!summaryFiles.some(item=>item.role==="voucher") && <p role="status" className="text-sm text-orange-800">Ainda não foi selecionado um voucher.</p>}
            {!summaryFiles.some(item=>item.role==="itinerary") && <p role="status" className="text-sm text-orange-800">Ainda não foi selecionado um roteiro.</p>}
            <label className="flex items-start gap-2 text-sm font-semibold"><input type="checkbox" className="size-4 shrink-0 appearance-auto" checked={summaryReviewValid} disabled={busy} onChange={event=>setSummaryReviewed(event.currentTarget.checked?summaryReviewKey:"")} /><span>Revisto: confirmei a informação, os destinatários e cada documento. Os PDFs são adequados a todos os destinatários e autorizo as ligações durante o prazo indicado. Aceito eventuais documentos em falta indicados acima.</span></label>
          </fieldset> : <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold">Anexos · até 3,8 MB no total</legend>
            {roles.filter(role => role === "other" || draft.template.required.includes(role)).map(role => <div key={role}>
              <label className="block text-sm">{emailAttachmentLabels[role]}{draft.template.required.includes(role) ? " *" : ""}
                <input type="file" accept={role === "other" ? ".pdf,.jpg,.jpeg,.png" : ".pdf"} multiple={role === "other"} disabled={busy} className={input}
                  onChange={event => setAttachments(current => ({ ...current, [role]: Array.from(event.target.files || []) }))} />
              </label>
              {attachments[role]?.length ? <p className="break-all text-xs">{attachments[role]?.map(file => file.name).join(", ")} <button type="button" className="underline" onClick={() => setAttachments(current => ({ ...current, [role]: [] }))}>Retirar</button></p> : null}
              {role === "quote" && canDownload && <button type="button" className="text-sm underline" disabled={(!nasDocument && !driveReady) || busy} onClick={() => void run(async () => {
                const file = nasDocument ? await downloadNasFile(authorizedFetch,data!.context.driveId!,3_800_000) : await downloadCrmDrivePdf(data!.driveClientId!, data!.context.driveId!, data!.context.driveFileName || "Proposta.pdf");
                if(file.type!=="application/pdf")throw Error("Escolhe um PDF.");
                setAttachments(current => ({ ...current, quote: [file] }));
              })}>Usar PDF associado</button>}
            </div>)}
          </fieldset>}
          {missing.length > 0 && <p className="text-sm text-orange-800">Completa no texto os campos assinalados: {missing.map(field => field.replaceAll("_", " ")).join(", ")}.</p>}
          {oversized && <p className="text-sm text-red-700">{summaryMode?"O limite é de 10 documentos e 60 MB no total.":"O limite é de 10 ficheiros e 3,8 MB no total."}</p>}
          <div className="flex flex-wrap gap-2">
            <button className={button} disabled={busy || oversized || data.context.archived || !selectedRecipients.addresses.length || selectedRecipients.invalid || summaryMode && (!summaryReviewValid || !summaryRecipientsValid || (summaryFiles.length>0&&!data?.travelSummary?.expiresOn)) || Boolean(missing.length || missingAttachments.length) || draft.template.key === "precontract" && !draft.reply && !draft.template.precontractGroups}>Enviar email</button>
            {!summaryMode && <button type="button" className={secondary} disabled={busy} onClick={() => setModel(draft.template)}>Editar modelo</button>}
            <button type="button" className={secondary} disabled={busy} onClick={() => setDraft(null)}>Fechar rascunho</button>
          </div>
        </form>}
        {model && <form className="space-y-3" onSubmit={event => {
          event.preventDefault();
          void run(async () => {
            await request({ action: "template", template: model.key, subject: model.subject, body: model.body });
            const refreshed = await load();
            const saved = refreshed.templates.find(template => template.key === model.key);
            if (saved) {
              const reply = draft?.reply;
              const draftFiles = attachments;
              compose(saved, reply, draft ?? undefined);
              setAttachments(draftFiles);
            }
            setNotice("Modelo guardado para futuras mensagens neste idioma.");
          });
        }}>
          <p className="text-sm">Edita o texto reutilizável. Os campos entre chavetas são preenchidos a partir da ficha.</p>
          <label className="block text-sm">Assunto do modelo<input required maxLength={240} className={input} value={model.subject} onChange={event => setModel({ ...model, subject: event.target.value })} /></label>
          <label className="block text-sm">Texto do modelo<textarea required maxLength={16000} rows={12} className={input} value={model.body} onChange={event => setModel({ ...model, body: event.target.value })} /></label>
          <button className={button} disabled={busy}>Guardar e aplicar modelo</button>{" "}
          <button type="button" className={secondary} disabled={busy} onClick={() => setModel(null)}>Voltar ao rascunho</button>
        </form>}
        {unmatched.length > 0 && <div className="space-y-2 text-sm"><h4 className="font-semibold">Mensagens do cliente por associar</h4>
          {unmatched.map(candidate => <div key={candidate.key} className="flex flex-wrap items-center justify-between gap-2"><span>{candidate.subject} · {formatDate(candidate.date)}</span>
            <button type="button" className={secondary} disabled={busy} onClick={() => void sync(candidate)}>Associar a esta ficha</button>
          </div>)}</div>}
        {!summaryMode && <div className="space-y-2 border-t border-slate-200 pt-3">
          <h4 className="text-sm font-semibold">Histórico de email</h4>
          {data.history.length === 0 && <p className="text-sm text-slate-500">Ainda sem mensagens associadas.</p>}
          {data.history.map(message => <details key={message.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
            <summary className="cursor-pointer break-words"><strong>{message.subject}</strong> · {states[message.state]} · {formatDate(message.occurred_at)}{message.proposal_version ? " · v" + message.proposal_version : ""}</summary>
            <p className="mt-2 break-all text-xs text-slate-600">{message.sender} → {message.recipient}{message.cc ? " · CC " + message.cc : ""}</p>
            <p className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words">{message.body}</p>
            {!!message.attachments.length && <p className="mt-2 break-all text-xs">Documentos: {message.attachments.map(file => file.filename+(file.share_id?" (QR + ligação)":"")).join(", ")}</p>}
            {message.direction === "in" && (scope !== "proposal" || message.proposal_version === version) && <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={secondary} disabled={busy || Boolean(draft)} onClick={() => {
                const template = data.templates.find(item => !item.required.length && item.key !== "precontract");
                if (template) compose(template, message);
              }}>Responder</button>
              {onAcceptReply && <button type="button" className={secondary} disabled={busy} onClick={() => onAcceptReply(message)}>Preparar registo de aceitação</button>}
            </div>}
          </details>)}
        </div>}
      </>}
    </>}
  </section>;
}
