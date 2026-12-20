import {lisbonDay} from "@/lib/crm-calendar";
import { useState, type FormEvent } from "react";
import { officeButton, officeInput, officeSecondary, type AuthorizedFetch } from "@/lib/crm-office-types";
import { formatMoney } from "@/lib/crm-finance";
import CrmDriveDocuments from "./crm-drive-documents";
import CrmStoredDocument from "./crm-stored-document";
import {downloadNasFile,isNasFile,nasIdFromUrl,storedDocumentUrl,resolveLegacyNasId,legacyDriveIdFromUrl} from "@/lib/crm-nas-client";
import { authorizeDrive, downloadDriveFile, loadGoogle } from "@/lib/crm-drive-client";
import { driveDocumentTypes } from "@/lib/crm-drive-picker";
import type { BookingDetails } from "@/lib/crm-booking-details";
import { additionalInsuranceMarker, insuranceCommission, insuranceFinanceSource, insurancePricing } from "@/lib/crm-insurance";
import type { ServiceFinance } from "@/lib/crm-service-finance";

import { insurancePlans as plans, readInsuranceCertificate } from "@/lib/crm-insurance-certificate";

type InsuranceDraft = { id: string; name: string; plan: string; reference: string };
const policyUrl = storedDocumentUrl;
type Insurance = Partial<ServiceFinance> & { booking?: BookingDetails; id: string; title: string; reference: string | null; provider: string | null; details: string | null; starts_on: string | null; ends_on: string | null };
const cents = (value: string) => Math.round(Number(value) * 100);
const amount = (value: number) => (value / 100).toFixed(2);

async function readPolicyFile(file: File, onProgress: (message: string) => void) {
  const { readBookingPdfText, scanBookingDocument } = await import("@/lib/crm-document-scan");
  const signal = AbortSignal.timeout(120_000);
  const embedded = file.type === "application/pdf"
    ? readInsuranceCertificate(await readBookingPdfText(file, signal).catch(() => ""))
    : { plan: "", reference: "" };
  if (embedded.plan && embedded.reference.includes(" / ")) return embedded;
  try {
    const scanned = readInsuranceCertificate(await scanBookingDocument(file, signal, onProgress));
    return {
      plan: embedded.plan || scanned.plan,
      reference: scanned.reference.includes(" / ") ? scanned.reference : embedded.reference || scanned.reference,
    };
  } catch (cause) {
    if (embedded.plan || embedded.reference) return embedded;
    throw cause;
  }
}

async function getPolicyFile(authorizedFetch: AuthorizedFetch, id: string) {
  const resolved=isNasFile(id)?id:await resolveLegacyNasId(authorizedFetch,id);
  if(resolved)return downloadNasFile(authorizedFetch,resolved,15*1024*1024);
  const response = await authorizedFetch("/api/crm/drive?picker=1");
  const { clientId } = await response.json();
  if (!response.ok || typeof clientId !== "string") throw new Error("A ligação ao Google Drive não está disponível.");
  await loadGoogle();
  const signal = AbortSignal.timeout(90_000);
  const token = await authorizeDrive(clientId, signal);
  return downloadDriveFile(token, id, driveDocumentTypes, 15 * 1024 * 1024, signal);
}

function InsuranceEditor({ completed, tripId, title, service, draft, onDraftSaved, onDiscard, authorizedFetch, onChanged }: { completed:boolean; tripId: string; title: string; service?: Insurance; draft?: InsuranceDraft; onDraftSaved?: () => void; onDiscard?: () => void; authorizedFetch: AuthorizedFetch; onChanged: () => Promise<void> }) {
  const [plan, setPlan] = useState(service?.title ?? draft?.plan ?? "");
  const [reference, setReference] = useState(service?.reference ?? draft?.reference ?? "");
  const [net, setNet] = useState(service?.net_cost == null ? "" : String(service.net_cost));
  const [sale, setSale] = useState(service?.sale_price == null ? "" : String(service.sale_price));
  const [saved, setSaved] = useState(service);
  const [showDrive, setShowDrive] = useState(false);
  const [paidOn,setPaidOn] = useState(service?.commission_paid_on ?? "");
  const today = lisbonDay(new Date().toISOString());
  const [settled, setSettled] = useState(service?.service_status === "completed");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const cost = cents(net);
  const salePrice = cents(sale);
  const preserveSettlement = settled && saved?.service_status === "completed" &&
    cost === Math.round((saved.net_cost ?? -1) * 100) &&
    salePrice === Math.round((saved.sale_price ?? -1) * 100) && saved.service_commission != null;
  const pricing = insurancePricing(cost, salePrice);
  const margin = preserveSettlement ? Math.round((saved?.service_commission ?? 0) * 100) : pricing.margin;
  const gupi = preserveSettlement ? salePrice - margin : pricing.gupi;
  const agency = gupi - cost;
  const financeSource = preserveSettlement ? saved?.finance_source ?? insuranceFinanceSource : insuranceFinanceSource;
  const valid = net !== "" && sale !== "" && Number.isFinite(cost) && Number.isFinite(margin) && cost >= 0 && margin >= 0;
  async function request(path: string, method: string, body: unknown) {
    const response = await authorizedFetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Não foi possível guardar.");
    return result;
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !plans.includes(plan)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request("/api/crm/trip-services", saved ? "PATCH" : "POST", {
        ...(saved ? { id: saved.id } : {}), trip_id: tripId, service_type: "insurance", title: plan,
        provider: saved?.provider || "Insure", reference, details: additionalInsuranceMarker, booking: draft ? { ...saved?.booking, drive_url: policyUrl(draft.id) } : saved?.booking ?? {},
        starts_on: saved?.starts_on || null, ends_on: saved?.ends_on || null,
      });
      const current = result.service as Insurance;
      setSaved(current);
      await request("/api/crm/service-finance", "POST", {
        id: current.id, trip_id: tripId, version: current.finance_version ?? 0,
        ...(settled && paidOn ? {commission_paid_on: paidOn} : {}),
        service_status: settled ? "completed" : "confirmed",
        sale_price: amount(cents(sale)), net_cost: amount(cost), service_commission: amount(margin),
        service_adjustment: null, finance_currency: "EUR", finance_basis: "booking",
        finance_quantity: 1, commission_method: "markup", finance_source: financeSource,
      });
      setSaved({ ...current, commission_paid_on: settled && paidOn || null, finance_version: (current.finance_version ?? 0) + 1, finance_source: financeSource, service_status: settled ? "completed" : "confirmed", sale_price: salePrice / 100, net_cost: cost / 100, service_commission: margin / 100 });
      setNotice("Seguro guardado.");
      if (!service) { setSaved(undefined); setPlan(""); setReference(""); setNet(""); setSale(""); setSettled(false); setPaidOn(""); }
      onDraftSaved?.();
      await onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar."); }
    finally { setBusy(false); }
  }
  async function readLinkedPolicy() {
    const linkedId = nasIdFromUrl(saved?.booking?.drive_url) || /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/view(?:[?#].*)?$/.exec(saved?.booking?.drive_url ?? "")?.[1];
    if (!linkedId) return;
    setBusy(true); setError(""); setNotice("A ler apólice…");
    try {
      const fields = await readPolicyFile(await getPolicyFile(authorizedFetch, linkedId), setNotice);
      if (!fields.reference) throw new Error("Não foi possível identificar o número da apólice ou do certificado.");
      setReference(fields.reference);
      setNotice("Apólice lida. Confirma a referência e carrega em Guardar seguro.");
    } catch (cause) {
      setNotice("");
      setError(cause instanceof Error ? cause.message : "Não foi possível ler a apólice.");
    } finally { setBusy(false); }
  }
  async function linkPolicy(file: { drive_file_id: string }, original?: File) {
    if (!saved) return;
    setBusy(true); setError("");
    try {
      const drive_url = policyUrl(file.drive_file_id);
      setNotice("A ler apólice…");
      const fields = await (original ? Promise.resolve(original) : getPolicyFile(authorizedFetch, file.drive_file_id))
        .then(document => readPolicyFile(document, setNotice)).catch(() => null);
      const nextReference = fields?.reference || reference;
      const result = await request("/api/crm/trip-services", "PATCH", {
        id: saved.id, trip_id: tripId, service_type: "insurance", title: saved.title, provider: saved.provider || "Insure",
        reference: nextReference, details: additionalInsuranceMarker, starts_on: saved.starts_on, ends_on: saved.ends_on,
        booking: { ...saved.booking, drive_url },
      });
      setSaved(result.service); setShowDrive(false); setReference(nextReference);
      setNotice(fields?.reference ? "Apólice associada e referência preenchida." : "Apólice associada. Podes tentar ler a referência através de «Ler apólice».");
      await onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível associar a apólice."); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!saved || !window.confirm("Remover este seguro da viagem?")) return;
    setBusy(true); setError("");
    try { await request("/api/crm/trip-services", "DELETE", { id: saved.id }); setSaved(undefined); await onChanged(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível remover."); }
    finally { setBusy(false); }
  }
  return <div className="space-y-2"><form onSubmit={save} className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
    <h4 className="font-semibold sm:col-span-2">{service ? "Seguro registado" : draft ? "Rever dados da apólice" : "Adicionar seguro"}</h4>
    {draft && <p className="text-sm sm:col-span-2"><CrmStoredDocument className="underline" id={draft.id} authorizedFetch={authorizedFetch}>{draft.name}</CrmStoredDocument> · Confirma o NET Insure e o preço de venda.</p>}
    <label className="text-sm">Seguro<select className={officeInput} value={plan} onChange={e => setPlan(e.target.value)} required>
      <option value="">Selecionar seguro</option>{plan && !plans.includes(plan) && <option value={plan}>{plan} (seleciona o plano)</option>}
      {[...plans].sort((a,b)=>Number(!/^(Silver|Gold)/.test(a))-Number(!/^(Silver|Gold)/.test(b))).map(p => <option key={p}>{p}</option>)}
    </select></label>
    {plans.includes(plan)&&<div className="rounded-lg bg-slate-50 p-3 text-sm sm:col-span-2">
      <span>{plan.endsWith(" Plus")?"Com cancelamento antecipado segundo as condições da apólice.":"Sem cobertura de cancelamento antecipado."}</span>
      <button type="button" className="ml-2 underline" onClick={async()=>{
        try{await navigator.clipboard.writeText(plan+(plan.endsWith(" Plus")?" · Inclui cancelamento antecipado nos termos da apólice.":" · Sem cobertura de cancelamento antecipado."));setNotice("Texto copiado.");}
        catch{setError("Não foi possível copiar o texto.");}
      }}>Copiar descrição</button></div>}
    <label className="text-sm">Apólice / certificado<input className={officeInput} value={reference} onChange={e => setReference(e.target.value)} maxLength={100}/></label>
    <label className="text-sm">Preço NET Insure (€)<input className={officeInput} type="number" min="0" max="999999999" step="0.01" required value={net} onChange={e => setNet(e.target.value)}/></label>
    <div className="rounded-lg bg-slate-50 p-3 text-sm">{preserveSettlement ? "Valor GupiTravel registado" : "Valor GupiTravel"}<strong className="block text-lg">{net === "" ? "—" : formatMoney(gupi / 100, "EUR")}</strong>Comissão da agência: {net === "" ? "—" : formatMoney(agency / 100, "EUR")}</div>
    <label className="text-sm">Preço de venda ao cliente (€)<input className={officeInput} type="number" min="0" max="999999999" step="0.01" required value={sale} onChange={e => setSale(e.target.value)}/></label>
    <label className="text-sm">A minha comissão (€)<input className={officeInput} type="number" min="0" step="0.01" value={net === "" || sale === "" ? "" : amount(margin)} onChange={e => setSale(e.target.value === "" ? "" : amount(pricing.gupi + cents(e.target.value)))} disabled={net === "" || preserveSettlement}/></label>
    {net !== "" && sale !== "" && margin < 0 && <p className="text-sm text-red-700 sm:col-span-2">O preço de venda não pode ser inferior ao valor GupiTravel.</p>}
    <label className="text-sm sm:col-span-2">
      Estado da tua comissão
      <select className={officeInput} value={settled ? "received" : "pending"} onChange={e => { setSettled(e.target.value === "received"); setPaidOn(saved?.commission_paid_on ?? today); }}>
        <option value="pending">{completed?"Por receber":"Prevista"}</option>
        <option disabled={!completed&&!settled} value="received">Recebida na íntegra</option>
      </select>
    </label>
    {settled && <label className="text-sm sm:col-span-2">Data de recebimento da comissão do seguro
      <input className={officeInput} type="date" max={today} value={paidOn} required={saved?.service_status!=="completed" || !!saved.commission_paid_on} onChange={e=>setPaidOn(e.target.value)}/>
      {!paidOn && <span>Sem data · excluída dos totais por período. </span>}
      Se a GupiTravel fez uma única transferência, regista na reserva apenas a parte que exclui o seguro.
    </label>}
    <div className="flex flex-wrap gap-2 sm:col-span-2"><button className={officeButton} disabled={busy || !valid || !plans.includes(plan)}>{busy ? "A guardar…" : "Guardar seguro"}</button>{saved && <button type="button" className={officeSecondary} disabled={busy} onClick={() => void remove()}>Remover</button>}{draft && !saved && <button type="button" className={officeSecondary} disabled={busy} onClick={onDiscard}>Dispensar revisão</button>}</div>
    {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}{saved && !service ? " O registo pode já existir; tenta guardar novamente." : ""}</p>}
    {notice && <p role="status" className="text-sm sm:col-span-2">{notice}</p>}
  </form>
  {service && saved && <div className="rounded-xl border border-slate-200 p-3">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={officeSecondary} disabled={busy} onClick={() => setShowDrive(v => !v)}>{showDrive ? "Fechar documentos" : saved.booking?.drive_url ? "Substituir apólice" : "Adicionar apólice"}</button>
      {saved.booking?.drive_url && <button type="button" className={officeSecondary} disabled={busy} onClick={() => void readLinkedPolicy()}>Ler apólice</button>}
      {saved.booking?.drive_url && ((nasIdFromUrl(saved.booking.drive_url)||legacyDriveIdFromUrl(saved.booking.drive_url)) ? <CrmStoredDocument className={officeSecondary} id={(nasIdFromUrl(saved.booking.drive_url)||legacyDriveIdFromUrl(saved.booking.drive_url))!} authorizedFetch={authorizedFetch} resolveLegacy legacyUrl={saved.booking.drive_url}>Abrir apólice</CrmStoredDocument> : <a className={officeSecondary} href={saved.booking.drive_url} target="_blank" rel="noreferrer">Abrir apólice</a>)}
    </div>
    {showDrive && <CrmDriveDocuments authorizedFetch={authorizedFetch} tripId={tripId} title={title} onUploaded={linkPolicy} onChooseLinked={file => { void linkPolicy(file); }}/>}
  </div>}
  </div>;
}

export function CrmTripInsurance({ completed, tripId, title, services, authorizedFetch, onChanged }: { completed:boolean; tripId: string; title: string; services: Insurance[]; authorizedFetch: AuthorizedFetch; onChanged: () => Promise<void> }) {
  const [showImport, setShowImport] = useState(false);
  const [drafts, setDrafts] = useState<InsuranceDraft[]>([]);
  const [reading, setReading] = useState("");
  async function preparePolicy(file: { drive_file_id: string; file_name: string }, original?: File) {
    const id = file.drive_file_id;
    if (services.some(service => service.booking?.drive_url === policyUrl(id))) return;
    let fields = { plan: "", reference: "" };
    if (original || isNasFile(id)) {
      setReading("A ler " + file.file_name + "…");
      try {
        fields = await readPolicyFile(original || await getPolicyFile(authorizedFetch,id), setReading);
      } catch {
        // Keep any partial PDF fields so the remaining values can be entered in the draft.
      } finally {
        setReading("");
      }
    }
    setDrafts(current => current.some(draft => draft.id === id) ? current : [...current, { id, name: file.file_name, ...fields }]);
  }
  const dismiss = (id: string) => setDrafts(current => current.filter(draft => draft.id !== id));
  const active = services.filter(s => s.service_status !== "cancelled" && s.finance_currency === "EUR" && s.finance_basis === "booking" && s.service_commission != null);
  const sum = active.reduce((t, s) => t + Math.round(insuranceCommission(s) * 100), 0);
  const received = active.filter(s => s.service_status === "completed").reduce((t, s) => t + Math.round(insuranceCommission(s) * 100), 0);
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold">Seguros de viagem</h3><a href="https://www.travelfrontiers.pt/seguros/" target="_blank" rel="noreferrer" className="text-sm underline">Comparar os oito seguros</a></div>
    <p className="text-sm">Apenas seguros adicionais, vendidos separadamente da reserva original. Valores totais por apólice, em euros. O valor GupiTravel é o NET Insure acrescido de 25%. A tua comissão é a diferença entre a venda e o valor GupiTravel.</p>
    <div className="rounded-xl border border-slate-200 p-4">Comissão dos seguros registados: <strong>{formatMoney(sum / 100, "EUR")}</strong> · Recebida: {formatMoney(received / 100, "EUR")} · Por receber: {formatMoney((sum - received) / 100, "EUR")}</div>
    {!services.length && <p className="text-sm">Sem seguro registado.</p>}
    <button type="button" className={officeButton} disabled={Boolean(reading)} onClick={() => setShowImport(value => !value)}>{showImport ? "Fechar importação" : "Carregar apólices"}</button>
    {showImport && <CrmDriveDocuments tripId={tripId} title={title} authorizedFetch={authorizedFetch} multiple onUploaded={preparePolicy} onChooseLinked={file => { void preparePolicy(file); }}/>}
    {reading && <p role="status" className="text-sm">{reading}</p>}
    {drafts.map(draft => <InsuranceEditor completed={completed} key={draft.id} tripId={tripId} title={title} draft={draft} authorizedFetch={authorizedFetch} onChanged={onChanged} onDraftSaved={() => dismiss(draft.id)} onDiscard={() => dismiss(draft.id)}/>)}
    {services.map(service => <details id={"crm-trip-service-"+service.id} key={service.id} className="rounded-xl border border-slate-200 p-3">
      <summary className="cursor-pointer"><span className="font-semibold">{service.title}</span><span className="block text-xs text-slate-500">{service.reference||"Sem referência"} · {service.service_status==="cancelled"?"Cancelado":service.service_status==="completed"?"Comissão recebida":"Comissão por receber"}</span><span className="mt-1 block text-sm">Venda: <strong>{formatMoney(service.sale_price??null,service.finance_currency||"EUR")}</strong> · Comissão: <strong>{service.service_commission==null?"Por definir":formatMoney(insuranceCommission(service),service.finance_currency||"EUR")}</strong> · Editar</span></summary>
      <div className="mt-3"><InsuranceEditor completed={completed} tripId={tripId} title={title} service={service} authorizedFetch={authorizedFetch} onChanged={onChanged}/></div>
    </details>)}
    <details className="rounded-xl border border-slate-200 p-3" open={!services.length&&!drafts.length}><summary className="cursor-pointer font-semibold">+ Adicionar seguro manualmente</summary><div className="mt-3"><InsuranceEditor completed={completed} key={tripId+"-new"} tripId={tripId} title={title} authorizedFetch={authorizedFetch} onChanged={onChanged}/></div></details>
  </section>;
}
