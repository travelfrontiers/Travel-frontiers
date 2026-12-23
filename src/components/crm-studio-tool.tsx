"use client";

import {scheduleCrmRead} from "./crm-read";
import { type FormEvent, useCallback, useEffectEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useClient, useCurrentUser } from "sanity";
import { Archive, ArchiveRestore, Trash2, ArrowUpRight, Check, Copy, Moon, Sun, CalendarDays, FileWarning, Inbox, ListTodo, Plane, Send, ShieldCheck, Users } from "lucide-react";
import styles from "./crm-studio-tool.module.css";
import CrmDriveDocuments from "./crm-drive-documents";
import CrmTravelShareManager from "./crm-travel-share-manager";
import CrmNasMigration from "./crm-nas-migration";

import CrmDocumentScanner from "./crm-document-scanner";
import CrmNewClientForm from "./crm-new-client-form";
import CrmClientDrawer from "./crm-client-drawer";
import { activeClientTravel, clientPage, directoryDocumentFlags, latestDocumentExpiries, matchesClientSearch } from "@/lib/crm-client-directory";
import CrmClientBillingFields from "./crm-client-billing-fields";
import CrmInvoices from "./crm-invoices";
import CrmPostTrip from "./crm-post-trip";
import TripClientSelect from "./crm-trip-client-select";
import CrmProposals from "./crm-proposals";
import { requestProposalAction, requestProposalStatus, type LeadProposalLink } from "@/lib/crm-lead-proposals";
import { deliveryTaskId } from "@/lib/crm-reservation-flow";
import { ReservationFlow, type FlowEmail } from "./crm-reservation-flow";
import CrmEmailPanel from "./crm-email-panel";
import CrmPrecontractReplies from "./crm-precontract-replies";
import CrmEmailTemplateEditor from "./crm-email-template-editor";
import CrmManualLeadForm from "./crm-manual-lead-form";
import { isManualLeadSource, manualLeadSources } from "@/lib/crm-manual-lead";
import CrmCalendar from "./crm-calendar";
import CrmPayments, { FinanceTrip } from "./crm-payments";
import CrmActivity from "./crm-activity";
import CrmDuplicates from "./crm-duplicates";
import CrmChecklistTemplates, { CrmTripTemplatePicker } from "./crm-checklist-templates";
import { travelTypeLabels, type EntityContext, type OpenTarget, type TripBoardActivity } from "@/lib/crm-office-types";
import CrmWorkspaceNavigation, { type CrmView as View } from "./crm-workspace-navigation";
import { TripInsurancePrices, TripPrices } from "./crm-trip-prices";
import CrmReservationIndex from "./crm-reservation-index";
import CrmTripList from "./crm-trip-list";
import { tripNextAction, type TripQuickAction } from "@/lib/crm-trip-next-action";
import CrmTripBoard from "./crm-trip-board";
import CrmHeaderShortcuts from "./crm-header-shortcuts";
import CrmIphoneWidgetSetup from "./crm-iphone-widget-setup";
import CrmCommissionDialog, { TripCommissionSummary, type CommissionRequest } from "./crm-commission-dialog";
import CrmCommissionWorkspace, { hasOpenCommission, type CommissionSort, type CommissionView } from "./crm-commission-workspace";
import tripStyles from "./crm-trip-tabs.module.css";
import { CrmTripTabs, CrmTripPanel, type ReservationAction, type TripTab } from "./crm-trip-tabs";
import { commissionStates, formatMoney, type FinanceSummary } from "@/lib/crm-finance";
import CrmTripAlerts from "./crm-trip-alerts";
import { bookingAlerts, passportReviewLimit, tripContextAlerts, type TripAlert } from "@/lib/crm-trip-alerts";
import { addDays, lisbonDay } from "@/lib/crm-calendar";
import CrmAgenda from "./crm-agenda";
import { itineraryWorkspaceUrl } from "@/lib/itinerary-workspace";
import CrmWorkDashboard from "./crm-work-dashboard";
import CrmBusinessOverview from "./crm-business-overview";
import {contactTask,showCustomerEvent,groupPayments,type DashboardData,type DashboardPriority} from "@/lib/crm-dashboard";
import { CrmServiceFinanceEditor, CrmServiceFinanceSummary } from "./crm-service-finance";
import { CrmTripInsurance } from "./crm-trip-insurance";
import { isAdditionalInsurance } from "@/lib/crm-insurance";
import type { ServiceFinance } from "@/lib/crm-service-finance";
import { CrmOperationalServices } from "./crm-operational-services";
import { CrmPdfServiceFields, readPdfServices } from "./crm-pdf-service-fields";
import { flightLocatorSummary } from "@/lib/crm-booking-details";
import {CancellationReview} from "./crm-cancellation-review";
import CrmExistingTripPdf from "./crm-existing-trip-pdf";
import { readBookingForm, type BookingDetails } from "@/lib/crm-booking-details";
import type { TripPdfFields } from "@/lib/crm-trip-pdf";

const adminEmail = "tf.travel.frontiers@gmail.com";
const leadStatuses = [
  { id: "new", label: "Novos pedidos" }, { id: "quote_preparing", label: "A preparar orçamento" },
  { id: "quote_sent", label: "Orçamento enviado" }, { id: "awaiting_reply", label: "A aguardar resposta" },
  { id: "won", label: "Ganho" }, { id: "lost", label: "Perdido" },
] as const;
const tripStatuses = [
  { id: "planning", label: "Em preparação" }, { id: "confirmed", label: "Confirmada" },
  { id: "travelling", label: "Em viagem" }, { id: "completed", label: "Concluída" }, { id: "cancelled", label: "Cancelada" },
] as const;

type LeadStatus = (typeof leadStatuses)[number]["id"];
type Lead = {
  email_links?: {id:string}[];
  id: string; created_at: string; full_name: string; email: string | null; language: "pt" | "en" | "fr"; source: string;
  phone: string | null; destination: string | null; departure_date: string | null; return_date: string | null;
  date_flexible: boolean; travel_period: string | null; archived_at: string | null; client_id: string | null; adults: number; children_ages: number[]; travel_style: string | null;
  budget: string | null; notes: string | null; status: LeadStatus; internal_notes: string | null; follow_up_date: string | null; lost_reason: string | null;
};
function matchesLeadFollowUp(lead: Lead, filter: string, today: string) {
  if (!filter) return true;
  if (filter === "none") return !lead.follow_up_date;
  if (lead.status === "won" || lead.status === "lost" || !lead.follow_up_date) return false;
  return filter === "overdue" ? lead.follow_up_date < today : lead.follow_up_date >= today;
}

type Client = { id: string; full_name: string; birth_date?: string | null; email: string | null; phone: string | null; nif?: string | null; address?: string | null; language: "pt" | "en" | "fr"; internal_notes: string | null; source: string; created_at: string; updated_at: string };

type ClientDocument = { id: string; client_id: string; document_type: "passport" | "identity_card" | "residence_permit" | "other"; document_number: string; expires_on: string; created_at: string; updated_at: string };
type TripTask = { id: string; trip_id: string; title: string; due_at: string | null; completed: boolean; sort_order: number; source_service_id?: string | null; template_item_id?: string | null; template_override?: boolean };
type TripService = Partial<ServiceFinance> & { id: string; trip_id: string; service_type: "flight" | "accommodation" | "activity" | "transfer" | "insurance" | "other"; title: string; provider: string | null; reference: string | null; starts_on: string | null; ends_on: string | null; details: string | null; sort_order: number; booking?: BookingDetails; departure_at?: string | null; checkin_opens_at?: string | null; updated_at?: string };
type Trip = { gross_price?: number | null; net_price?: number | null; archived_at: string | null; travel_type: string; id: string; client_id: string | null; client_ids: string[]; lead_id: string | null; reference: string | null; extra_references?: string | null; destination: string | null; departure_date: string | null; return_date: string | null; status: (typeof tripStatuses)[number]["id"]; operator: string | null; adults: number | null; children_count: number | null; total_amount: number | null; currency: string; trip_notes: string | null; services: TripService[]; tasks: TripTask[] };

const budgetLabels: Record<string, string> = {
  under_500: "Até 500 €", "500_1000": "500 € – 1.000 €", "1000_1500": "1.000 € – 1.500 €",
  "1500_2000": "1.500 € – 2.000 €", over_2000: "Mais de 2.000 €", undecided: "Ainda não defini",
};
const documentTypeLabels: Record<ClientDocument["document_type"], string> = {
  passport: "Passaporte", identity_card: "Cartão de cidadão", residence_permit: "Título de residência", other: "Outro documento",
};
const tripServiceTypeLabels: Record<TripService["service_type"], string> = { flight: "Voo", accommodation: "Alojamento", activity: "Atividade/bilhete", transfer: "Transfer", insurance: "Seguro", other: "Outro serviço" };
const metricToneClasses: Record<string, { card: string; icon: string; value: string }> = {
  sky: { card: "border-sky-100 from-white to-sky-50 hover:border-sky-300", icon: "bg-sky-100 text-sky-800", value: "text-sky-950" },
  teal: { card: "border-orange-100 from-white to-orange-50 hover:border-orange-300", icon: "bg-orange-100 text-orange-800", value: "text-orange-950" },
  violet: { card: "border-violet-100 from-white to-violet-50 hover:border-violet-300", icon: "bg-violet-100 text-violet-800", value: "text-violet-950" },
  blue: { card: "border-blue-100 from-white to-blue-50 hover:border-blue-300", icon: "bg-blue-100 text-blue-800", value: "text-blue-950" },
  rose: { card: "border-rose-100 from-white to-rose-50 hover:border-rose-300", icon: "bg-rose-100 text-rose-800", value: "text-rose-950" },
  amber: { card: "border-amber-100 from-white to-amber-50 hover:border-amber-300", icon: "bg-amber-100 text-amber-800", value: "text-amber-950" },
  slate: { card: "border-slate-200 from-white to-slate-50 hover:border-slate-300", icon: "bg-slate-100 text-slate-700", value: "text-slate-950" },
};
const pipelineStageColors: Record<LeadStatus, string> = {
  new: "bg-sky-500", quote_preparing: "bg-indigo-500",
  quote_sent: "bg-violet-500", awaiting_reply: "bg-amber-500", won: "bg-emerald-500", lost: "bg-slate-400",
};
const archiveButton = "rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-60";
const inputClass = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-700 focus:ring-2 focus:ring-orange-700/20";

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("pt-PT", { dateStyle: "medium", timeZone: "Europe/Lisbon" }).format(new Date(value));
}

function localDateInput(value: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function CopyClientField({ label, value }: { label: string; value: string }) {
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(null), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  const Icon = status === "copied" ? Check : Copy;
  return <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
    <button type="button" onClick={() => void copy()} aria-label={"Copiar " + label}
      className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100">
      <Icon className="size-3.5" aria-hidden="true" />{status === "copied" ? "Copiado" : "Copiar"}
    </button>
    <span role="status" className={status === "failed" ? "text-xs text-red-700" : "sr-only"}>
      {status === "failed" ? "Não foi possível copiar." : status === "copied" ? label + " copiado." : ""}
    </span>
  </span>;
}

function ClientDocumentForm({ document, saving, onSubmit, onDelete }: {
  document?: ClientDocument; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onDelete?: () => void;
}) {
  const field = "block min-w-0 space-y-1 text-xs font-semibold text-slate-600";
  return <form onSubmit={onSubmit} className="grid min-w-0 gap-3">
    <label className={field}>{document ? "Tipo" : "Novo tipo"}
      <select name="document_type" defaultValue={document?.document_type || "passport"} className={inputClass}>
        {Object.entries(documentTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <label className={field}>Número/ID
      <input name="document_number" required maxLength={80} defaultValue={document?.document_number || ""} className={inputClass} />
    </label>
    <label className={field}>Data de validade
      <input name="expires_on" type="date" required defaultValue={document?.expires_on || ""} className={inputClass} />
    </label>
    <div className="flex flex-wrap gap-2">
      <button disabled={saving} className="rounded-full bg-orange-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-60">{document ? "Guardar" : "Adicionar"}</button>
      {onDelete && <button type="button" disabled={saving} onClick={onDelete} className="rounded-full border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">Apagar</button>}
    </div>
  </form>;
}

function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function dateAfterDays(days: number) {
  const today = new Date(`${localToday()}T00:00:00Z`);
  today.setUTCDate(today.getUTCDate() + days);
  return today.toISOString().slice(0, 10);
}

function daysUntilDate(value: string) {
  const today = new Date(`${localToday()}T00:00:00Z`).getTime();
  return Math.round((new Date(`${value}T00:00:00Z`).getTime() - today) / 86_400_000);
}

function activeLeadFollowups(leads: Lead[]) {
  return leads.filter((lead) => !lead.archived_at && lead.status !== "won" && lead.status !== "lost" && lead.follow_up_date);
}

export default function CrmStudioTool() {
  const client = useClient({ apiVersion: "2021-06-07" });
  const user = useCurrentUser();
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const savedTheme = window.localStorage.getItem("travel-frontiers-crm-theme");
      return (savedTheme === "light" || savedTheme === "dark" ? savedTheme : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    } catch { return "light"; }
  });
  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try { window.localStorage.setItem("travel-frontiers-crm-theme", next); } catch { /* Keep the current session preference. */ }
  }
  const [token, setToken] = useState("");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadLinks, setLeadLinks] = useState<Record<string, { recent: LeadProposalLink[]; active?: LeadProposalLink }>>({});
  const [requestOrigin, setRequestOrigin] = useState<{ id: string; label: string; top: number; left: number } | null>(null);
  const pipelineBoard = useRef<HTMLDivElement>(null);
  const tripPosition = useRef<{ view: "trips" | "commissions"; top: number; left: number; target: string } | null>(null);
  const tripRestore = useRef<typeof tripPosition.current>(null);
  const [tripProposalOrigin,setTripProposalOrigin] = useState<{id: string; label: string; tab: TripTab} | null>(null);
  const [tripItemFocus,requestTripFocus] = useState<{id:string}|null>(null);
  function setTripItemFocus(id:string) {requestTripFocus(id?{id}:null);}
  const [tripPaymentFocus,setTripPaymentFocus] = useState<{ due?: string; id?:string } | undefined>(undefined);
  const [receiptRequest, setReceiptRequest] = useState<{fromFlow:boolean}|null>(null);
  const returnScroll = useRef<{ top: number; left: number } | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [documents, setDocuments] = useState<ClientDocument[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [selected, setSelected] = useState<Lead | null>(null);

  const [sourceBooking,setSourceBooking]=useState<{trip:string;id:string;name:string}|null>(null);
  const [invoiceRevision,setInvoiceRevision]=useState(0);
  const [view, setView] = useState<View>("dashboard");
  const [tripClock, setTripClock] = useState(0);
  useEffect(() => {
    const update = () => setTripClock(Date.now());
    const initial = window.setTimeout(update, 0);
    const timer = window.setInterval(update, 30000);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); };
  }, []);
  const [tripTab, setTripTab] = useState<TripTab>("summary");
  // Keep the financial editors mounted when switching between these four views.
  const accountTab = tripTab==="payments"||tripTab==="billing"||tripTab==="commission" ? tripTab : "summary";
  const [financeSummaries, setFinanceSummaries] = useState<FinanceSummary[]>([]);
  const [financeListStatus, setFinanceListStatus] = useState<"loading"|"ready"|"error">("loading");
  const [tripBalance, setTripBalance] = useState("");
  const [tripCommission, setTripCommission] = useState("");
  const [commissionRequest,setCommissionRequest]=useState<CommissionRequest|null>(null);
  const [commissionSort, setCommissionSort] = useState<CommissionSort>("confirmation");
  const [commissionView, setCommissionView] = useState<CommissionView>("all");
  const [commissionPeriod, setCommissionPeriod] = useState("");
  const [showArchivedLeads, setShowArchivedLeads] = useState(false);
  const [showLeadForm, setShowLeadForm] = useState(false);
  const [editingLeadId, setEditingLeadId] = useState("");
  const [showArchivedTrips, setShowArchivedTrips] = useState(false);
  const [search, setSearch] = useState("");
  const [workData,setWorkData]=useState<DashboardData|null>(null);
  const [workLoading,setWorkLoading]=useState(true);
  const [clientSearch, setClientSearch] = useState("");
  const [showClientForm, setShowClientForm] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [showTripForm, setShowTripForm] = useState(false);
  const [showPdfImport, setShowPdfImport] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<TripPdfFields | null>(null);
  const [removedPdfServices, setRemovedPdfServices] = useState<number[]>([]);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfSource, setPdfSource] = useState<File | null>(null);
  const [pdfToArchive, setPdfToArchive] = useState<{ tripId: string; file: File } | null>(null);

  const [draggingLeadId, setDraggingLeadId] = useState<string | null>(null);
  const [dropTargetStatus, setDropTargetStatus] = useState<LeadStatus | null>(null);
  const [movingLeadId, setMovingLeadId] = useState<string | null>(null);
  const [leadMove, setLeadMove] = useState<{ id: string; status: LeadStatus } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [protectedDelete,setProtectedDelete]=useState<string|null>(null);
  const [requestError, setError] = useState("");
  const error = !loading && user?.email?.toLowerCase()===adminEmail && !token
    ? "Não foi possível ler a credencial da sessão Google do Studio. Atualiza a página do Admin e tenta novamente."
    : requestError;
  const [saved, setSaved] = useState(false);

  const [proposalId, setProposalId] = useState("");
  const [proposalTripId, setProposalTripId] = useState("");
  const [proposalStatusFilter, setProposalStatusFilter] = useState("");
  const [sentProposalCount, setSentProposalCount] = useState<number | null>(null);
  const [calendarKind, setCalendarKind] = useState("");
  const [calendarDay, setCalendarDay] = useState("");
  const [tripListView,setTripListView]=useState<"trips"|"commissions">("trips");
  const [proposalContext, setProposalContext] = useState<EntityContext | null>(null);
  const [activityContext, setActivityContext] = useState<EntityContext | null>(null);
  const [focused, setFocused] = useState<OpenTarget | null>(null);
  const [leadFilter, setLeadFilter] = useState("");
  const [followupFilter, setFollowupFilter] = useState("");
  const [leadBoard,setLeadBoard]=useState(false);
  const [leadSort, setLeadSort] = useState("newest");
  const [clientLanguage, setClientLanguage] = useState("");
  const [clientFilter, setClientFilter] = useState("");
  const [clientSort, setClientSort] = useState("name");
  const [clientPageNumber, setClientPageNumber] = useState(1);
  const [commissionQuery,setCommissionQuery]=useState("");
  const [tripQuery, setTripQuery] = useState("");
  const [tripState, setTripState] = useState("");
  const [tripType, setTripType] = useState("");
  const [tripPerson, setTripPerson] = useState("");
  const [tripFrom, setTripFrom] = useState("");
  const [tripTo, setTripTo] = useState("");
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [tripSort, setTripSort] = useState("departure");
  const [tripLayout, setTripLayout] = useState<"board" | "list" | "compact">("compact");
  const [boardActivity, setBoardActivity] = useState<Record<string, TripBoardActivity> | null>(null);
  const boardVisible = view === "trips" && focused?.type !== "trip" && tripLayout === "board" && !showArchivedTrips;

  function goToView(nextView: View) {
    setRequestOrigin(null);
    setTripProposalOrigin(null);
    setFocused(null);
    setView(nextView);
  }

  useEffect(() => {
    function syncSession() {
      if (!user) { setToken(""); return; }
      const clientToken = client.config().token;
      const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
      let storedToken = "";
      try {
        const storedValue = projectId ? window.localStorage.getItem(`__studio_auth_token_${projectId}`) : null;
        if (storedValue) {
          try {
            const parsed = JSON.parse(storedValue) as { token?: unknown };
            storedToken = typeof parsed.token === "string" ? parsed.token : storedValue;
          } catch { storedToken = storedValue; }
        }
      } catch { /* Use the Studio client if browser storage is unavailable. */ }
      setToken(clientToken || storedToken || "");
    }
    syncSession();
    window.addEventListener("focus", syncSession);
    window.addEventListener("storage", syncSession);
    return () => { window.removeEventListener("focus", syncSession); window.removeEventListener("storage", syncSession); };
  }, [client, user]);

  const authorizedFetch = useCallback((url: string, init: RequestInit = {}) => fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
    cache: "no-store",
  }), [token]);

  const generations=useRef({leads:0,clients:0,trips:0,documents:0});
  type Dataset=keyof typeof generations.current;
  const [unavailable,setUnavailable]=useState<Partial<Record<Dataset,"pending"|"failed">>>({});
  const refresh = useCallback(async (silent = false, only?: Dataset) => {
    if (!token || user?.email?.toLowerCase() !== adminEmail) { setLoading(false); return; }
    if (!silent) setLoading(true);
    setError("");
    const datasets=only?[only]:Object.keys(generations.current) as Dataset[];
    const requests=datasets.map(async key=>{
      const generation=++generations.current[key];
      if(!silent || only)setUnavailable(prev=>({...prev,[key]:"pending"}));
      try {
        const response=await authorizedFetch("/api/crm/"+key);
        if(!response.ok) throw new Error();
        const items=(await response.json())[key];
        if(!Array.isArray(items))throw new Error();
        if(generations.current[key]!==generation)return;
        if(key==="clients")setClients(items);
        if(key==="trips")setTrips(items);
        if(key==="documents")setDocuments(items);
        if(key==="leads"){
          const records = items as (Lead & { recent_proposals?: LeadProposalLink[]; active_proposals?: LeadProposalLink[] })[];
          setLeadLinks(Object.fromEntries(records.filter(record => Array.isArray(record.recent_proposals) && Array.isArray(record.active_proposals))
            .map(record => [record.id, { recent: record.recent_proposals!, active: record.active_proposals![0] }])));
          setLeads(records.map(record => {
            const lead = {...record};
            delete lead.recent_proposals;
            delete lead.active_proposals;
            return lead;
          }));
        }
        setUnavailable(prev=>({...prev,[key]:undefined}));
      } catch {
        if(generations.current[key]===generation)setUnavailable(prev=>({...prev,[key]:"failed"}));
      } finally {
        if(!silent && generations.current[key]===generation)setLoading(false);
      }
    });
    await Promise.all(requests);
  }, [authorizedFetch, token, user?.email]);

  useEffect(() => {
    const current=generations.current;
    const cancel=scheduleCrmRead(refresh);
    return ()=>{cancel(); for(const key of Object.keys(current) as Dataset[])current[key]++;};
  }, [refresh]);

  const visibleLeads = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase("pt-PT"), today = localToday();
    return leads.filter(lead => Boolean(lead.archived_at) === showArchivedLeads && (!normalized || (lead.full_name+" "+(lead.email||"")+" "+(lead.destination||"")+" "+(lead.phone||"")).toLocaleLowerCase("pt-PT").includes(normalized)) &&
      (!leadFilter || lead.status===leadFilter) && matchesLeadFollowUp(lead, followupFilter, today))
      .sort((a,b)=>leadSort==="name"?a.full_name.localeCompare(b.full_name):leadSort==="oldest"?a.created_at.localeCompare(b.created_at):b.created_at.localeCompare(a.created_at));
  }, [leads, search, leadFilter, followupFilter, leadSort, showArchivedLeads]);

  useEffect(() => {
    if (!leadMove || view !== "pipeline" || selected) return;
    document.getElementById("crm-lead-card-" + leadMove.id)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [leadMove, view, selected]);

  const directoryToday = localToday();
  const clientDirectory = useMemo(() => {
    const tripsByClient = new Map<string, Trip[]>();
    const documentsByClient = new Map<string, ClientDocument[]>();
    const leadsByClient = new Map<string, Lead[]>();
    const referenceByTrip = new Map<string, (string | null | undefined)[]>();
    for (const trip of trips) {
      referenceByTrip.set(trip.id, [trip.reference, trip.extra_references, ...(trip.services ?? [])
        .filter(service => service.service_type === "flight" && service.booking?.status !== "cancelled")
        .map(service => service.booking?.pnr)]);
      for (const id of new Set([trip.client_id, ...(trip.client_ids ?? [])])) {
        if (!id) continue;
        const entries = tripsByClient.get(id);
        if (entries) entries.push(trip); else tripsByClient.set(id, [trip]);
      }
    }
    for (const document of documents) {
      const entries = documentsByClient.get(document.client_id);
      if (entries) entries.push(document); else documentsByClient.set(document.client_id, [document]);
    }
    for (const lead of leads) {
      if (!lead.client_id) continue;
      const entries = leadsByClient.get(lead.client_id);
      if (entries) entries.push(lead); else leadsByClient.set(lead.client_id, [lead]);
    }
    return clients.map(client => {
      const trips = tripsByClient.get(client.id) ?? [];
      const documents = documentsByClient.get(client.id) ?? [];
      const leads = leadsByClient.get(client.id) ?? [];
      const active = activeClientTravel(trips, directoryToday);
      const next = active[0];
      const expiries = latestDocumentExpiries(documents);
      const passport = expiries.get("passport");
      const passportReviewTrip = passport ? active.find(trip => {
        const date = trip.return_date;
        return date && /^\d{4}-\d{2}-\d{2}$/.test(date) && passport.expires_on < passportReviewLimit(date);
      }) : undefined;
      const flags = {...directoryDocumentFlags(expiries, directoryToday, addDays(directoryToday, 30)), passportReview:Boolean(passportReviewTrip)};
      return {client, trips, documents, leads, next, flags, passportReviewTrip, references: trips.flatMap(trip => referenceByTrip.get(trip.id) ?? [])};
    });
  }, [clients, trips, documents, leads, directoryToday]);
  const visibleClients = useMemo(() => clientDirectory
    .filter(({client,trips,next,flags,references}) =>
      (!clientLanguage || client.language === clientLanguage) &&
      (!clientFilter ||
        (clientFilter === "travelled" && trips.length > 0) ||
        (clientFilter === "booked" && Boolean(next)) ||
        (clientFilter === "expiring" && (flags.expiring || flags.expired)) ||
        (clientFilter === "documents" && (flags.expiring || flags.expired || flags.passportReview))) &&
      matchesClientSearch(clientSearch, [client.full_name, client.email], client.phone, references))
    .sort((a,b) => (clientSort === "newest" ? b.client.created_at.localeCompare(a.client.created_at) : a.client.full_name.localeCompare(b.client.full_name,"pt-PT")) || a.client.id.localeCompare(b.client.id)),
  [clientDirectory, clientSearch, clientLanguage, clientFilter, clientSort]);
  const directoryPage = clientPage(visibleClients, clientPageNumber);
  const selectedClientEntry = focused?.type === "client" ? clientDirectory.find(entry => entry.client.id === focused.id) : undefined;
  const clientTravelCount = clientDirectory.filter(entry => entry.next).length;
  const clientDocumentCount = clientDirectory.filter(({flags}) => flags.expiring || flags.expired || flags.passportReview).length;
  const financeByTrip = useMemo(() => new Map(financeSummaries.map(item => [item.trip_id, item])), [financeSummaries]);
  const commissionTrip=commissionRequest&&trips.find(t=>t.id===commissionRequest.id);
  const insuranceTrips=new Set(trips.filter(t=>t.services.some(isAdditionalInsurance)).map(t=>t.id));
  const listQuery=view==="commissions"?commissionQuery:tripQuery;
  const visibleTrips = trips.filter(t => {
    const finance = financeByTrip.get(t.id);
    const travelerIds = t.client_ids ?? [];
    const text = [t.destination,t.reference,t.operator,...(view === "commissions" ? (finance?.additional_commissions ?? []).map(product => product.label) : []),tripClientName(t,clients,leads),
      ...clients.filter(client => travelerIds.includes(client.id)).map(client => client.full_name)].filter(Boolean).join(" ");
    const matchesPayments = !tripBalance || Number(tripBalance === "overdue" ? finance?.overdue_amount : finance?.balance) > 0;
    const matchesCommission = view === "commissions" || !tripCommission || (finance && (tripCommission === "pending" ? t.status !== "cancelled" && hasOpenCommission(finance) :
      tripCommission === "collectible" ? Number(finance.commission_to_receive)>0 :
      tripCommission === "discrepancy" ? finance.commission_has_discrepancy : finance.commission_state === tripCommission));
    const matchesPeriod = view !== "commissions" || !commissionPeriod || finance?.commission_confirmed_on?.slice(0, 7) === commissionPeriod;
    return matchesPeriod && Boolean(t.archived_at) === showArchivedTrips &&
      (!listQuery.trim() || text.toLocaleLowerCase("pt-PT").includes(listQuery.trim().toLocaleLowerCase("pt-PT"))) &&
      (!tripState || t.status === tripState) && (!tripType || t.travel_type === tripType) &&
      (!tripPerson || t.client_id === tripPerson || travelerIds.includes(tripPerson)) &&
      (!tripFrom || Boolean(t.departure_date && t.departure_date >= tripFrom)) &&
      (!tripTo || Boolean(t.departure_date && t.departure_date <= tripTo)) &&
      (financeListStatus !== "ready" || (matchesPayments && matchesCommission));
  }).sort((a,b)=>tripSort==="destination"?(a.destination||"").localeCompare(b.destination||""):(a.departure_date||"9999").localeCompare(b.departure_date||"9999"));

  useEffect(() => {
    if (view !== "dashboard" || !token || user?.email?.toLowerCase() !== adminEmail) return;
    const controller = new AbortController();
    authorizedFetch("/api/crm/proposals?status=sent", { signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!controller.signal.aborted) setSentProposalCount(response.ok && Number.isInteger(data.total) ? data.total : null);
      })
      .catch(() => { if (!controller.signal.aborted) setSentProposalCount(null); });
    return () => controller.abort();
  }, [view, token, user?.email, authorizedFetch]);

  useEffect(() => {
    if (!boardVisible || !token || user?.email?.toLowerCase() !== adminEmail) return;
    const controller = new AbortController();
    authorizedFetch("/api/crm/trips?view=board", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setBoardActivity(data.board ?? null);
      })
      .catch(() => { if (!controller.signal.aborted) setBoardActivity(null); });
    return () => controller.abort();
  }, [boardVisible, token, user?.email, authorizedFetch, trips]);

  const [flowMessages, setFlowMessages] = useState<FlowEmail[] | null>(null);
  const loadFlow = useCallback(async () => {
    try {
      const response = await authorizedFetch("/api/crm/reservation-flow");
      if (!response.ok) throw new Error();
      setFlowMessages((await response.json()).messages);
    } catch { setFlowMessages(null); }
  }, [authorizedFetch]);
  useEffect(() => { if (token && user?.email && (view === "dashboard" || view === "trips")) return scheduleCrmRead(loadFlow); }, [token,user?.email,view,loadFlow,focused?.id]);
  const quietRefresh = useCallback(() => refresh(true), [refresh]);
  const workDay=tripClock?lisbonDay(new Date(tripClock).toISOString()):"";
  const loadWork=useCallback(async(signal?:AbortSignal)=>{
    setWorkLoading(true);setWorkData(null);
    try{
      const response=await authorizedFetch("/api/crm/dashboard",{signal});
      const data=await response.json();
      if(!response.ok||typeof data.today!=="string")throw Error("dashboard");
      if(!signal?.aborted)setWorkData(data);
    }catch{if(!signal?.aborted)setWorkData(null);}
    finally{if(!signal?.aborted)setWorkLoading(false);}
  },[authorizedFetch]);
  useEffect(()=>{
    if(!token||user?.email?.toLowerCase()!==adminEmail||view!=="dashboard")return;
    const controller=new AbortController();const cancel=scheduleCrmRead(()=>loadWork(controller.signal));return ()=>{cancel();controller.abort();};
  },[token,user?.email,view,workDay,loadWork]);
  const refreshFinance = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await authorizedFetch("/api/crm/finance", { signal });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.trips)) throw new Error();
      if (!signal?.aborted) {
        setFinanceSummaries(data.trips);
        setFinanceListStatus("ready");
      }
    } catch {
      if (!signal?.aborted) {
        setFinanceSummaries([]);
        setFinanceListStatus("error");
      }
    }
  }, [authorizedFetch]);
  useEffect(() => {
    if (!token || user?.email?.toLowerCase() !== adminEmail) return;
    const controller = new AbortController();
    const cancel=scheduleCrmRead(()=>refreshFinance(controller.signal));
    return () => {cancel();controller.abort();};
  }, [token, user?.email, refreshFinance]);

  const refreshAfterFinance = useCallback(async () => {
    await Promise.all([quietRefresh(), refreshFinance()]);
  }, [quietRefresh, refreshFinance]);

  function captureTripPosition(id: string, area: "trips" | "commissions") {
    tripPosition.current = { view: area, top: window.scrollY, left: document.querySelector("[data-trip-scroll]")?.scrollLeft ?? 0, target: id };
  }
  function returnToTrips() {
    tripRestore.current = tripPosition.current;
    tripPosition.current = null;
    goToView(tripListView);
  }
  useLayoutEffect(() => {
    const position = tripRestore.current;
    if (!position || view !== position.view || focused || loading) return;
    tripRestore.current = null;
    const scroller = document.querySelector<HTMLElement>("[data-trip-scroll]");
    if (scroller) scroller.scrollLeft = position.left;
    window.scrollTo(0, position.top);
    Array.from(document.querySelectorAll<HTMLElement>("[data-return-trip]"))
      .find(node => node.dataset.returnTrip === position.target && node.getClientRects().length)?.focus({ preventScroll: true });
  }, [view, focused, loading]);
  function openTrip(id: string, tab: TripTab = "summary", taskId?: string, backTo: "trips"|"commissions" = "trips") {
    if (view === backTo && focused?.type !== "trip") captureTripPosition(id, backTo);
    else if (view !== "proposals" && focused?.type !== "trip") tripPosition.current = null;
    setTripItemFocus(""); setTripPaymentFocus(undefined); setReceiptRequest(null);
    setTripListView(backTo);
    setSelected(null); setError(""); setTripTab(tab);
    goToView("trips"); setFocused({ type: "trip", id, taskId });
  }
  function showSection(tab:TripTab, target?:string) {
    if (focused?.type!=="trip") return;
    setTripPaymentFocus(undefined);
    setReceiptRequest(null);
    setTripItemFocus(target || focused.id+"-panel-"+tab);
    setTripTab(tab);
  }
  function reservationShortcut(id:string, action:ReservationAction) {
    const tab=action==="receipt"?"payments":action==="ocr"?"services":"documents";
    if(focused?.type==="trip"&&focused.id===id) showSection(tab);
    else openTrip(id,tab);
    if(action==="receipt") setReceiptRequest({fromFlow:false});
    if(action==="ocr") setTripItemFocus("trip-ocr-"+id);
  }
  function flowStep(trip:Trip) {
    const sent=(key:string)=>flowMessages?.some(m=>m.trip_id===trip.id && m.template_key===key && m.state==="sent");
    if(flowMessages && !sent("precontract")) return {label:"Rever email pré-contratual",anchor:"trip-precontract-"+trip.id};
    if(flowMessages && Number(financeByTrip.get(trip.id)?.customer_net)>0) {
      if(!sent("booking")) return {label:"Rever email pós-contratual",anchor:"trip-booking-"+trip.id};
      if(!trip.tasks.some(t=>t.id===deliveryTaskId(trip.id)&&t.completed)) return {label:"Preparar ou entregar roteiro",anchor:"trip-itinerary-"+trip.id};
    }
    return {label:"Consultar acompanhamento da reserva",anchor:"reservation-flow-"+trip.id};
  }
  function openFinance(tripId: string) {
    if (tripId) { openTrip(tripId, "payments"); return; }
    setError(""); goToView("payments");
  }
  function openAgendaItem(item:DashboardPriority){
    const target=item.target;
    if(target.type==="lead"){
      goToView("pipeline");
      openTarget(target);
      requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('[role="dialog"] input[name="follow_up_date"]')?.focus());
      return;
    }
    openTarget(target);
    if(target.type!=="trip")return;
    if(item.kind==="checkin"){
      const task=trips.find(t=>t.id===target.id)?.tasks.find(t=>"booking-"+t.id===item.id);
      if(task?.source_service_id)setTripItemFocus("crm-trip-service-"+task.source_service_id);
    }else if(item.kind==="booking" && item.id.startsWith("booking-"))setTripItemFocus("crm-trip-service-"+item.id.slice(8));
    else if(target.tripTab==="communications")setTripItemFocus("reservation-flow-"+target.id);
    else if(target.tripTab==="posttrip")setTripItemFocus(target.id+"-panel-posttrip");
  }
  function openTarget(target: OpenTarget) {
    if (target.type === "trip") { openTrip(target.id, target.tripTab ?? (target.finance ? "payments" : target.taskId ? "tasks" : "summary"), target.taskId); return; }
    setSelected(null); setError("");
    if (target.type==="lead") { const lead=leads.find(l=>l.id===target.id); if(lead){setSelected(lead);setSaved(false);} else setError("Este pedido já não existe."); return; }
    if (target.type==="proposal") { setProposalId(target.id);setProposalStatusFilter("");setProposalTripId("");setProposalContext(null);goToView("proposals");return; }
    goToView("clients"); setEditingClientId(null); setFocused(target);
  }
  // Notification URLs only navigate after the usual CRM login.
  const followNotification = useEffectEvent(()=>{
    if(loading||!token||user?.email?.toLowerCase()!==adminEmail)return;
    const url=new URL(window.location.href),type=url.searchParams.get("tf_action"),id=url.searchParams.get("tf_id"),tab=url.searchParams.get("tf_tab"),task=url.searchParams.get("tf_task");
    const valid=(value:string|null):value is string=>Boolean(value&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
    if(!type||!valid(id)||!["trip","lead","proposal"].includes(type))return;
    if(type==="trip"){
      if(unavailable.trips)return;
      if(!trips.some(t=>t.id===id)){setError("Esta viagem já não está disponível.");return;}
      const targetTab:TripTab=tab==="posttrip"?"posttrip":tab==="payments"?"payments":tab==="flights"?"flights":tab==="hotels"?"hotels":tab==="tasks"?"tasks":tab==="communications"?"communications":tab==="commission"?"commission":"summary";
      openTrip(id,targetTab,valid(task)&&targetTab==="tasks"?task:undefined);
      const paymentId=url.searchParams.get("tf_payment");
      if(targetTab==="payments" && valid(paymentId))setTripPaymentFocus({id:paymentId});
    }else if(type==="lead"){
      if(unavailable.leads)return;
      if(!leads.some(l=>l.id===id)){setError("Este pedido já não está disponível.");return;}
      goToView("pipeline");openTarget({type:"lead",id});
    }else openTarget({type:"proposal",id});
    for(const key of ["tf_action","tf_id","tf_tab","tf_task","tf_payment"])url.searchParams.delete(key);
    window.history.replaceState(window.history.state,"",url.pathname+url.search+url.hash);
  });
  useEffect(()=>scheduleCrmRead(()=>followNotification()),[loading,token,user?.email,leads,trips,unavailable]);
  function openTripProposals(id: string) {
    const trip = trips.find(item => item.id === id);
    if (view === "trips" && focused?.type !== "trip") captureTripPosition(id, "trips");
    const tab = focused?.id === id && focused.type === "trip" ? tripTab : "communications";
    setProposalContext(null); setProposalId(""); setProposalStatusFilter(""); setProposalTripId(id); goToView("proposals");
    if (trip) setTripProposalOrigin({ id, label: [trip.destination,trip.reference].filter(Boolean).join(" · ") || "Viagem", tab });
    window.scrollTo(0, 0);
  }
  function openTripQuickAction(id: string, action: TripQuickAction) {
    const alert = action.alert;
    if (!alert) { openTrip(id, "payments"); setTripPaymentFocus({ due: action.due }); return; }
    if (alert.kind === "Passaporte" || alert.kind === "Documento") {
      openTrip(id, "travelers"); setTripItemFocus("crm-traveler-document-" + id + "-" + alert.id); return;
    }
    openTarget(alert.target);
    if (alert.kind === "Voo" || alert.kind === "Hotel") setTripItemFocus("crm-trip-service-" + alert.id);
    if (alert.kind === "Check-in") {
      const service = trips.find(item => item.id === id)?.tasks.find(task => task.id === alert.id)?.source_service_id;
      if (service) setTripItemFocus("crm-trip-service-" + service);
    }
  }
  useEffect(() => {
    if (!tripItemFocus || loading || focused?.type!=="trip") return;
    const panel=document.getElementById(focused.id+"-panel-"+tripTab);
    if(!panel) return;
    const requested=document.getElementById(tripItemFocus.id);
    const topOfTrip=tripTab==="summary"&&requested===panel?document.getElementById("trip-"+focused.id):null;
    const node=topOfTrip??(requested && panel.contains(requested) ? requested : panel);
    if(node instanceof HTMLDetailsElement) node.open=true;
    const target=node instanceof HTMLDetailsElement ? node.querySelector("summary") : node;
    target?.focus({preventScroll:true});
    const top=node.getBoundingClientRect().top;
    if(node!==panel || top<90 || top>window.innerHeight*0.55) node.scrollIntoView({block:"start"});
  }, [tripItemFocus,tripTab,focused,loading]);
  function newProposal(context: EntityContext) { setSelected(null);setProposalId("");setProposalStatusFilter("");setProposalTripId("");setProposalContext(context);goToView("proposals"); }
  function proposalFromRequest(lead: Lead, proposalId = "") {
    const origin = { id: lead.id, label: [lead.full_name, lead.destination].filter(Boolean).join(" · "),
      top: window.scrollY, left: pipelineBoard.current?.scrollLeft ?? 0 };
    setSelected(null);
    setProposalId(proposalId);
    setProposalStatusFilter("");
    setProposalTripId("");
    setProposalContext(proposalId ? null : { type: "lead", id: lead.id, label: lead.full_name });
    goToView("proposals");
    setRequestOrigin(origin);
    window.scrollTo(0, 0);
  }
  function returnToRequest() {
    if (!requestOrigin) return;
    returnScroll.current = requestOrigin;
    const lead = leads.find(item => item.id === requestOrigin.id);
    goToView("pipeline");
    setSaved(false);
    setSelected(lead ?? null);
    if (!lead) setError("O pedido já não está disponível.");
  }
  useLayoutEffect(() => {
    if (view !== "pipeline" || !returnScroll.current) return;
    const { top, left } = returnScroll.current;
    returnScroll.current = null;
    if (pipelineBoard.current) pipelineBoard.current.scrollLeft = left;
    window.scrollTo(0, top);
    document.getElementById("lead-title")?.focus({ preventScroll: true });
  }, [view]);
  function leadNextAction(lead: Lead) {
    const activeTrip = trips.find(item => item.lead_id === lead.id && !item.archived_at && item.status !== "cancelled");
    const links = leadLinks[lead.id];
    if (!links && !(lead.status === "won" && activeTrip)) return null;
    return requestProposalAction(lead.status, links?.active, activeTrip?.id);
  }
  function runLeadAction(lead: Lead, action: NonNullable<ReturnType<typeof leadNextAction>>) {
    if (action.type === "trip") openTrip(action.id);
    else proposalFromRequest(lead, action.type === "proposal" ? action.id : "");
  }

  function showHistory(context: EntityContext | null) {setSelected(null);setActivityContext(context);goToView("activity");}
  useEffect(()=>{if(!focused||loading||focused.type==="client"||(focused.type==="trip"&&(tripItemFocus||tripPaymentFocus||receiptRequest)))return;const id=focused.taskId?"task-title-"+focused.taskId:focused.type+"-"+focused.id;
    const element=document.getElementById(id);if(element){element.scrollIntoView({block:focused.type==="trip"&&!focused.taskId?"start":"center"});element.focus({preventScroll:true});}
  },[focused,loading,tripItemFocus,tripPaymentFocus,receiptRequest]);
  async function resetTemplateTask(taskId:string){setSaving(true);setError("");try{const r=await authorizedFetch("/api/crm/checklist-templates",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"reset_task",task_id:taskId})}),d=await r.json();if(!r.ok)throw new Error(d.error);await reloadTrips();}catch(c){setError(c instanceof Error?c.message:"Não foi possível retomar o automatismo.");}finally{setSaving(false);}}

  function applySavedLead(previous: Lead, savedLead: Lead) {
    if (savedLead?.id !== previous.id || !leadStatuses.some(stage => stage.id === savedLead.status)) {
      throw new Error("Não foi possível confirmar a fase guardada do pedido.");
    }
    const updated = { ...previous, ...savedLead };
    setLeads(current => current.some(entry => entry.id === updated.id)
      ? current.map(entry => entry.id === updated.id ? updated : entry) : [updated, ...current]);
    setSelected(current => current?.id === updated.id ? updated : current);
    if (previous.status === updated.status || updated.archived_at) return;
    // Keep an active phase filter, but follow the card to its destination.
    setLeadFilter(current => current === previous.status ? updated.status : current);
    setFollowupFilter(current => matchesLeadFollowUp(updated, current, localToday()) ? current : "");
    setLeadMove({ id: updated.id, status: updated.status });
  }

  async function saveLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setSaving(true); setSaved(false); setError("");
    const data = new FormData(event.currentTarget);
    try {
      const response = await authorizedFetch(`/api/crm/leads/${selected.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: data.get("status"), internal_notes: data.get("internal_notes"), follow_up_date: data.get("follow_up_date"), lost_reason: data.get("lost_reason") }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar as alterações.");
      applySavedLead(selected, result.lead as Lead);
      setSaved(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar as alterações."); }
    finally { setSaving(false); }
  }

  function manualLeadSaved(lead: Lead) {
    if (!leads.some(item => item.id === lead.id)) setLeadLinks(current => ({ ...current, [lead.id]: { recent: [] } }));
    setLeads(current => [lead, ...current.filter(item => item.id !== lead.id)]);
    setShowLeadForm(false);
    setEditingLeadId("");
    setSaved(false);
    setError("");
    setSelected(lead);
  }

  async function moveLead(leadId: string, status: LeadStatus) {
    const lead = leads.find((entry) => entry.id === leadId);
    if (!lead || lead.archived_at || lead.status === status || movingLeadId) return;
    setMovingLeadId(leadId); setLeadMove(null); setError("");
    try {
      const response = await authorizedFetch(`/api/crm/leads/${lead.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, internal_notes: lead.internal_notes || "", follow_up_date: lead.follow_up_date || "", lost_reason: status === "lost" ? lead.lost_reason || "" : "" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível mover o pedido.");
      applySavedLead(lead, result.lead as Lead);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível mover o pedido."); }
    finally { setMovingLeadId(null); setDraggingLeadId(null); }
  }

  async function createClientFromLead(lead: Lead) {
    if (lead.client_id) return;
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch(`/api/crm/leads/${lead.id}/client`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível criar o cliente.");
      const savedClient = result.client as Client;
      const updatedLead = result.lead as Lead;
      setClients((current) => current.some((client) => client.id === savedClient.id)
        ? current.map((client) => client.id === savedClient.id ? savedClient : client)
        : [...current, savedClient].sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-PT")));
      setLeads((current) => current.map((item) => item.id === updatedLead.id ? updatedLead : item));
      setSelected(updatedLead);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível criar o cliente."); }
    finally { setSaving(false); }
  }

  async function convertLead(lead: Lead) {
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch("/api/crm/trips", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lead_id: lead.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível criar a viagem.");
      await refreshAfterFinance(); openTrip(result.trip_id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível criar a viagem."); }
    finally { setSaving(false); }
  }

  async function createClient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError("");
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const response = await authorizedFetch("/api/crm/clients", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: data.get("full_name"), email: data.get("email"), phone: data.get("phone"), language: data.get("language"), internal_notes: data.get("internal_notes"), birth_date: data.get("birth_date"), nif: data.get("nif"), address: data.get("address"),
          document: data.has("document_type") ? { document_type: data.get("document_type"), document_number: data.get("document_number"),
            expires_on: data.get("expires_on"), reviewed: data.get("reviewed") === "on" } : undefined }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar o cliente.");
      setClients((current) => [...current, result.client as Client].sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-PT")));
      if (result.document) setDocuments(current => [...current, result.document as ClientDocument]);
      setShowClientForm(false); form.reset();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar o cliente."); }
    finally { setSaving(false); }
  }

  async function saveClient(event: FormEvent<HTMLFormElement>, client: Client) {
    event.preventDefault(); setSaving(true); setError("");
    const data = new FormData(event.currentTarget);
    try {
      const response = await authorizedFetch(`/api/crm/clients/${client.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: data.get("full_name"), birth_date: data.get("birth_date"), email: data.get("email"), phone: data.get("phone"), language: data.get("language"), internal_notes: data.get("internal_notes"), nif: data.get("nif"), address: data.get("address") }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível atualizar o cliente.");
      setClients((current) => current.map((entry) => entry.id === client.id ? result.client as Client : entry).sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-PT")));
      setEditingClientId(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível atualizar o cliente."); }
    finally { setSaving(false); }
  }

  async function deleteClient(client: Client) {
    const confirmed = window.confirm(`Apagar ${client.full_name}? A ficha, os documentos e os dados pessoais dos pedidos associados serão removidos. As viagens, tarefas e reservas ficam guardadas sem este cliente associado. Esta ação não pode ser anulada.`);
    if (!confirmed) return;
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch(`/api/crm/clients/${client.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível apagar o cliente.");
      setClients((current) => current.filter((entry) => entry.id !== client.id));
      setDocuments((current) => current.filter((entry) => entry.client_id !== client.id));
      setLeads((current) => current.map((lead) => lead.client_id === client.id ? { ...lead, client_id: null } : lead));
      setTrips((current) => current.map((trip) => {
        const clientIds = trip.client_ids.filter((id) => id !== client.id);
        return { ...trip, client_ids: clientIds, client_id: trip.client_id === client.id ? clientIds[0] || null : trip.client_id };
      }));
      setEditingClientId(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível apagar o cliente."); }
    finally { setSaving(false); }
  }

  async function deleteClientDocument(document: ClientDocument) {
    if (!window.confirm("Apagar o registo deste documento? O tipo, número e validade serão removidos da ficha. Esta ação não pode ser anulada.")) return;
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch(`/api/crm/documents/${document.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível apagar o documento.");
      setDocuments((current) => current.filter((entry) => entry.id !== document.id));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível apagar o documento."); }
    finally { setSaving(false); }
  }

  async function saveClientDocument(event: FormEvent<HTMLFormElement>, clientId: string, document?: ClientDocument) {
    event.preventDefault(); setSaving(true); setError("");
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const response = await authorizedFetch(document ? `/api/crm/documents/${document.id}` : "/api/crm/documents", {
        method: document ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: clientId, document_type: data.get("document_type"), document_number: data.get("document_number"), expires_on: data.get("expires_on") }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar o documento.");
      const savedDocument = result.document as ClientDocument;
      setDocuments((current) => (document ? current.map((entry) => entry.id === document.id ? savedDocument : entry) : [...current, savedDocument]).sort((a, b) => a.expires_on.localeCompare(b.expires_on)));
      if (!document) form.reset();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar o documento."); }
    finally { setSaving(false); }
  }

  async function createManualTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError("");
    const form = event.currentTarget; const data = new FormData(form);
    if (data.getAll("client_ids").length === 0) { setError("Seleciona pelo menos um cliente para a viagem."); setSaving(false); return; }
    try {
      const response = await authorizedFetch("/api/crm/trips", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ travel_type: data.get("travel_type") || "general", client_ids: data.getAll("client_ids"), reference: data.get("reference"), extra_references: data.get("extra_references"), destination: data.get("destination"), departure_date: data.get("departure_date"), return_date: data.get("return_date"), status: data.get("status"), operator: data.get("operator"), adults: data.get("adults"), children_count: data.get("children_count"), total_amount: data.get("total_amount"), currency: data.get("currency"), trip_notes: data.get("trip_notes"), services: readPdfServices(data) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível criar a viagem.");
      setShowTripForm(false); form.reset();
      if (pdfPreview && pdfSource) setPdfToArchive({ tripId: result.trip_id, file: pdfSource });
      setShowPdfImport(false); setPdfPreview(null); setPdfSource(null);
      await Promise.all([refresh(true),refreshFinance()]); openTrip(result.trip_id, pdfPreview && pdfSource ? "documents" : "summary");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível criar a viagem."); }
    finally { setSaving(false); }
  }

  async function previewTripPdf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setPdfPreview(null);
    const file = new FormData(event.currentTarget).get("pdf_file");
    if (!(file instanceof File) || !file.size) { setError("Seleciona um PDF de orçamento ou reserva."); return; }
    setPdfLoading(true); setPdfSource(null); setRemovedPdfServices([]);
    try {
      let fields:TripPdfFields|undefined;
      if(file.type==="application/pdf" && file.size<=4*1024*1024 && !new FormData(event.currentTarget).has("force_ocr")){
        const upload = new FormData(); upload.set("file", file);
        const response = await authorizedFetch("/api/crm/trips", { method: "POST", body: upload });
        const result = await response.json();
        if (!response.ok && response.status!==422) throw new Error(result.error || "Não foi possível ler o PDF.");
        fields=result.fields;
      }
      if(!fields?.services.length){
        try {
          const [{scanBookingDocument},{extractTripFieldsFromPdfText}]=await Promise.all([import("@/lib/crm-document-scan"),import("@/lib/crm-trip-pdf")]);
          const pages:import("@/lib/crm-trip-pdf").TicketTextItem[][]=[];
          const text=await scanBookingDocument(file,new AbortController().signal,()=>{},pages);
          const scan=extractTripFieldsFromPdfText(text,pages);
          fields=fields?{...fields,services:scan.services}:scan;
        }catch(e){if(!fields)throw e;}
      }
      setPdfPreview(fields);setPdfSource(file);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível ler o PDF."); }
    finally { setPdfLoading(false); }
  }

  useEffect(() => {
    if (pdfPreview) document.getElementById("crm-pdf-trip-clients")?.scrollIntoView({ block: "start" });
  }, [pdfPreview]);

  async function saveTripLabel(event: FormEvent<HTMLFormElement>, trip: Trip, field: "reference" | "destination") {
    event.preventDefault();
    const form = event.currentTarget;
    const value = String(new FormData(form).get(field) || "").trim();
    if (saving || !value) return;
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch("/api/crm/trips/" + trip.id, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: field === "reference" ? "booking_reference" : "rename", [field]: value, ["previous_" + field]: trip[field] }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) await reloadTrips();
        throw new Error(result.error || "Não foi possível guardar a alteração.");
      }
      setTrips(current => current.map(item => item.id === trip.id ? { ...item, [field]: result.trip[field] } : item));
      if (field === "destination") {
        form.closest("details")?.removeAttribute("open");
        void refreshFinance();
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar a alteração."); }
    finally { setSaving(false); }
  }

  async function saveTrip(event: FormEvent<HTMLFormElement>, trip: Trip) {
    if(!reviewTransition(trip,String(new FormData(event.currentTarget).get("status")))){event.preventDefault();return;}
    event.preventDefault(); setSaving(true); setError("");
    const data = new FormData(event.currentTarget);
    if (data.getAll("client_ids").length === 0) { setError("Seleciona pelo menos um cliente para a viagem."); setSaving(false); return; }
    try {
      const response = await authorizedFetch(`/api/crm/trips/${trip.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ travel_type: data.get("travel_type") || "general", client_ids: data.getAll("client_ids"), status: data.get("status"), reference: data.get("reference"), extra_references: data.get("extra_references"), destination: data.get("destination"), departure_date: data.get("departure_date") || null, return_date: data.get("return_date") || null, operator: data.get("operator"), adults: data.get("adults"), children_count: data.get("children_count"), total_amount: data.get("total_amount"), currency: data.get("currency"), trip_notes: data.get("trip_notes") }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar a viagem.");
      await Promise.all([reloadTrips(), refreshFinance()]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar a viagem."); }
    finally { setSaving(false); }
  }

  async function addTask(event: FormEvent<HTMLFormElement>, trip: Trip) {
    event.preventDefault(); setSaving(true); setError("");
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const response = await authorizedFetch(`/api/crm/trips/${trip.id}/tasks`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: data.get("title"), due_date: data.get("due_date") || null }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível adicionar a tarefa.");
      setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, tasks: [...item.tasks, result.task as TripTask] } : item));
      form.reset();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível adicionar a tarefa."); }
    finally { setSaving(false); }
  }

  async function saveTask(event: FormEvent<HTMLFormElement>, trip: Trip, task: TripTask) {
    event.preventDefault(); setSaving(true); setError("");
    const data = new FormData(event.currentTarget);
    try {
      const response = await authorizedFetch(`/api/crm/tasks/${task.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: data.get("title"), due_date: data.get("due_date") || null, completed: data.get("completed") === "on" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar a tarefa.");
      setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, tasks: item.tasks.map((entry) => entry.id === task.id ? result.task as TripTask : entry) } : item));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar a tarefa."); }
    finally { setSaving(false); }
  }

  async function toggleCheckin(trip: Trip, id: string, completed: boolean) {
    const task = trip.tasks.find(item => item.id === id);
    if (!task || saving || task.completed===completed) return;
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch("/api/crm/tasks/" + id, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({action:"complete",completed,previous_completed:task.completed}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível atualizar a tarefa.");
      setTrips(previous => previous.map(item => item.id === trip.id ?
        { ...item, tasks: item.tasks.map(task => task.id === id ? result.task as TripTask : task) } : item));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível atualizar a tarefa."); }
    finally { setSaving(false); }
  }

  async function reloadTrips() {
    const response = await authorizedFetch("/api/crm/trips");
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "O serviço foi alterado, mas não foi possível atualizar os lembretes. Atualiza o CRM.");
    setTrips(result.trips as Trip[]);
  }

  function reviewTransition(trip:Trip,status:string){
    if(status===trip.status||!["cancelled","completed"].includes(status))return true;
    const finance=financeByTrip.get(trip.id);
    const amounts=finance?("Recebido líquido "+formatMoney(finance.customer_net,finance.currency)+" · Saldo "+formatMoney(finance.balance,finance.currency)):"Dados financeiros por confirmar";
    const tasks=trip.tasks.filter(t=>!t.completed).length;
    return window.confirm([trip.destination||"Viagem",amounts,trip.services.length+" serviços · "+tasks+" tarefas pendentes",
      status==="cancelled"?"Revê penalizações, fornecedores, reembolsos, faturas, comissões e comunicações. Esta ação não cancela serviços externos nem emite reembolsos. Cancelar a viagem inteira?":
      "Revê pagamentos, faturação e seguimento. A comissão fica disponível para reconciliação. Concluir a viagem?"
    ].join("\n"));
  }
  async function moveTrip(tripId: string, status: string) {
    const trip = trips.find(item => item.id === tripId);
    if (!trip || trip.archived_at || saving || trip.status === status || !reviewTransition(trip,status)) return;
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch(`/api/crm/trips/${tripId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "move", status, previous_status: trip.status }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) await reloadTrips().catch(() => {});
        throw new Error(data.error || "Não foi possível mudar o estado da viagem.");
      }
      setTrips(current => current.map(item => item.id === tripId ? { ...item, status: data.trip.status } : item));
      await Promise.all([reloadTrips(), refreshFinance()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível atualizar a viagem.");
    } finally { setSaving(false); }
  }

  async function saveTripService(event: FormEvent<HTMLFormElement>, trip: Trip, service?: TripService) {
    event.preventDefault(); setSaving(true); setError("");
    const form = event.currentTarget; const data = new FormData(form);
    const serviceType = data.get("service_type");
    const booking = readBookingForm(data, serviceType);
    const serviceBody = { booking, trip_id: trip.id, service_type: serviceType, title: data.get("title"), provider: data.get("provider"), reference: data.get("reference"), starts_on: data.get("starts_on") || null, ends_on: data.get("ends_on") || null, details: data.get("details") };
    try {
      const response = await authorizedFetch("/api/crm/trip-services", { method: service ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(service ? { ...serviceBody, id: service.id } : serviceBody) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar o serviço.");
      await reloadTrips();
      if (!service) form.reset();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar o serviço."); }
    finally { setSaving(false); }
  }

  async function confirmHotel(trip: Trip, service: TripService) {
    if (saving || service.service_type !== "accommodation" || trip.archived_at || ["completed", "cancelled"].includes(trip.status) || ["confirmed", "cancelled"].includes(service.booking?.status || "")) return;
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch("/api/crm/trip-services", { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm-hotel", id: service.id, trip_id: trip.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível confirmar o hotel.");
      setTrips(current => current.map(item => item.id === trip.id ? { ...item, services: item.services.map(s => s.id === service.id ? { ...s, ...result.service } : s) } : item));
      await reloadTrips();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível confirmar o hotel."); }
    finally { setSaving(false); }
  }

  async function changeArchive(record: Lead | Trip, kind: "leads" | "trips") {
    if(kind==="trips"&&!record.archived_at&&"tasks" in record){
      const f=financeByTrip.get(record.id);
      if(!window.confirm([record.destination||"Viagem",record.tasks.filter(t=>!t.completed).length+" tarefas pendentes",
        f?"Saldo do cliente · "+formatMoney(f.balance,f.currency):"Saldo por verificar",
        f&&hasOpenCommission(f)?"Comissão por receber":"Confere a comissão e a faturação.",
        "Revê o pós-viagem. A viagem deixará de aparecer nas listas ativas. Arquivar?"
      ].join("\n")))return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await authorizedFetch(`/api/crm/${kind}/${record.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: !record.archived_at }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível atualizar o arquivo.");
      if (kind === "leads") {
        setLeads(current => current.map(entry => entry.id === record.id ? { ...entry, archived_at: result.archived_at } : entry));
        setSelected(null);
      } else {
        setTrips(current => current.map(entry => entry.id === record.id ? { ...entry, archived_at: result.archived_at } : entry));
        setFocused(null);
        await refreshFinance();
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível atualizar o arquivo."); }
    finally { setSaving(false); }
  }

  const linkedLeadIds = new Set(trips.map(trip=>trip.lead_id).filter(Boolean));
  function leadProtection(lead:Lead) {
    if(unavailable.trips || unavailable.leads)return "Aguarda a verificação de ligações";
    if(lead.email_links?.length)return "Emails associados · usa Arquivar";
    if(linkedLeadIds.has(lead.id))return "Viagem associada";
    const proposals=leadLinks[lead.id];
    return proposals?.active || proposals?.recent.length ? "Proposta associada" : "";
  }
  function leadActions(lead:Lead) {
    const reason=leadProtection(lead);
    const ArchiveIcon=lead.archived_at?ArchiveRestore:Archive;
    const archive=lead.archived_at?"Restaurar":"Arquivar";
    const busy=saving || movingLeadId!==null;
    return <div className={styles.leadActions}>
      <button type="button" disabled={busy} aria-label={archive+" pedido de "+lead.full_name}
        onClick={()=>void changeArchive(lead,"leads")}><ArchiveIcon aria-hidden="true" size={15}/>{archive}</button>
      {reason?<small>{reason} · protegido</small>:
        <button type="button" disabled={busy} aria-label={"Apagar pedido de "+lead.full_name} className={styles.deleteLead}
          onClick={()=>void deleteLead(lead)}><Trash2 aria-hidden="true" size={15}/>Apagar</button>}
    </div>;
  }
  async function deleteLead(lead: Lead) {
    if (saving || movingLeadId!==null || leadProtection(lead)) return;
    if (!window.confirm(`Apagar definitivamente o pedido de “${lead.full_name}”${lead.destination ? " para " + lead.destination : ""}? Esta ação não pode ser anulada. Para o manter no histórico, escolhe Cancelar e depois Arquivar.`)) return;
    setSaving(true);
    setError("");
    try {
      const response = await authorizedFetch(`/api/crm/leads/${lead.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível apagar o pedido.");
      setLeads(current => current.filter(entry => entry.id !== lead.id));
      setSelected(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível apagar o pedido."); }
    finally { setSaving(false); }
  }

  async function deleteTrip(trip: Trip,force=false) {
    if(saving)return;
    let confirmation:string|null=null;
    if(force){
      const expected=trip.reference?.trim()||"APAGAR";
      confirmation=window.prompt(`Eliminar definitivamente a viagem “${trip.destination||"Viagem"}”? Os pagamentos, prestações, comissões, descontos, serviços e tarefas sairão do CRM. Uma cópia financeira privada ficará para recuperação. Os clientes, propostas, emails e ficheiros físicos do NAS/Drive serão preservados. Isto não cancela a reserva na agência, nem devolve dinheiro.\n\nEscreve ${expected} para confirmar.`);
      if(confirmation!==expected)return;
    }else if(!window.confirm(`Apagar a viagem “${trip.destination || "Destino por definir"}”? Os clientes e o pedido comercial associado permanecem. Esta ação não pode ser anulada pelo CRM.`))return;
    setSaving(true);setError("");
    try{
      const response=await authorizedFetch(`/api/crm/trips/${trip.id}${force?"?force=1":""}`,force?{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirmation})}:{method:"DELETE"});
      const result=await response.json();
      if(!response.ok){
        if(!force&&result.code==="trip_has_finance")setProtectedDelete(trip.id);
        throw Error(result.error||"Não foi possível apagar a viagem.");
      }
      setProtectedDelete(null);
      setTrips(current=>current.filter(entry=>entry.id!==trip.id));
      setSelected(null);
      await refreshAfterFinance();
    }catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível apagar a viagem.");}
    finally{setSaving(false);}
  }

  async function deleteTripService(trip: Trip, service: TripService) {
    if (!window.confirm(`Remover o serviço “${service.title}”?`)) return;
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch("/api/crm/trip-services", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: service.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível remover o serviço.");
      await reloadTrips();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível remover o serviço."); }
    finally { setSaving(false); }
  }

  async function deleteTask(trip: Trip, task: TripTask) {
    if (task.source_service_id) { setError("Este lembrete é gerido automaticamente pelo voo. Edita ou remove o voo associado."); return; }
    if (!window.confirm(`Remover a tarefa “${task.title}”?`)) return;
    setSaving(true); setError("");
    try {
      const response = await authorizedFetch(`/api/crm/tasks/${task.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível remover a tarefa.");
      setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, tasks: item.tasks.filter((entry) => entry.id !== task.id) } : item));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível remover a tarefa."); }
    finally { setSaving(false); }
  }

  if (user && user.email?.toLowerCase() !== adminEmail) {
    return <main className="p-10"><h1 className="text-2xl font-bold">Acesso não autorizado</h1><p className="mt-2">Esta área CRM está reservada à conta autorizada.</p></main>;
  }

  const expiryAlerts = documents
    .filter((document) => daysUntilDate(document.expires_on) <= 30)
    .map((document) => ({ document, client: clients.find((entry) => entry.id === document.client_id), days: daysUntilDate(document.expires_on) }))
    .sort((a, b) => a.days - b.days);
  const currentLeads = leads.filter(lead => !lead.archived_at);
  const currentTrips = trips.filter(trip => !trip.archived_at);
  const activeLeads = currentLeads.filter((lead) => lead.status !== "won" && lead.status !== "lost");
  const newLeads = currentLeads.filter((lead) => lead.status === "new");
  const activeTrips = currentTrips.filter((trip) => trip.status !== "completed" && trip.status !== "cancelled");
  const tripStageCounts = tripStatuses.map((status) => ({ ...status, count: currentTrips.filter((trip) => trip.status === status.id).length }));
  const maxTripStageCount = Math.max(1, ...tripStageCounts.map((status) => status.count));
  const today = tripClock ? lisbonDay(new Date(tripClock).toISOString()) : localToday();
  const passportWarnings = view === "dashboard" ? trips.filter(trip => trip.return_date && trip.return_date >= today && !trip.archived_at && !["completed","cancelled"].includes(trip.status))
    .flatMap(trip => expiryAlertsForTrip(trip, clients, documents, today).filter(alert => alert.kind === "Passaporte")
      .map(alert => ({trip,alert}))) : [];
  const docsUnavailable=!!(unavailable.documents || unavailable.clients || unavailable.trips);
  const hasDocumentWarnings = docsUnavailable || expiryAlerts.length > 0 || passportWarnings.length > 0;
  const monthKey = today.slice(0, 7);
  const leadsThisMonth = currentLeads.filter((lead) => lead.created_at.slice(0, 7) === monthKey).length;
  const upcomingDepartures = activeTrips
    .filter((trip) => trip.departure_date && trip.departure_date >= today && trip.departure_date <= dateAfterDays(30))
    .sort((a, b) => (a.departure_date || "").localeCompare(b.departure_date || ""));
  const activeBookingAlerts = activeTrips.flatMap(trip => bookingAlerts(trip, today, tripClock).map(alert => ({
    ...alert, destination: trip.destination || "Viagem",
  })));
  const dueItems = [
    ...activeLeadFollowups(leads).map((lead) => ({ date: lead.follow_up_date!, title: `Seguimento · ${lead.full_name}`, detail: lead.destination || "Pedido de viagem", kind: "Seguimento" as const, target: { type: "lead", id: lead.id } as OpenTarget })),
    ...currentTrips.filter(trip=>trip.status!=="cancelled").flatMap((trip) => trip.tasks
      .filter((task) => !task.completed && task.due_at && !task.source_service_id)
      .map((task) => ({ date: lisbonDay(task.due_at!), title: task.title, detail: tripClientName(trip, clients, leads), kind: "Tarefa" as const, target: { type: "trip", id: trip.id, taskId: task.id } as OpenTarget }))),
    ...activeTrips.flatMap((trip) => [
      ...(trip.departure_date ? [{ date: trip.departure_date, title: `Partida · ${trip.destination || "Viagem"}`, detail: tripClientName(trip, clients, leads), kind: "Viagem" as const, target: { type: "trip", id: trip.id } as OpenTarget }] : []),
      ...(trip.return_date ? [{ date: trip.return_date, title: `Regresso · ${trip.destination || "Viagem"}`, detail: tripClientName(trip, clients, leads), kind: "Viagem" as const, target: { type: "trip", id: trip.id } as OpenTarget }] : []),
    ]),
  ].filter((item) => item.date <= dateAfterDays(14) && (item.kind === "Tarefa" || item.kind === "Seguimento" || item.date >= today)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  const overdueFollowups = activeLeadFollowups(leads).filter((lead) => lead.follow_up_date! < today).length;
  const overdueTasks = currentTrips.filter(trip=>trip.status!=="cancelled").reduce((count, trip) => count + trip.tasks.filter((task) => !task.completed && task.due_at && lisbonDay(task.due_at) < today).length, 0);
  const recentLeads = [...currentLeads].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);

  const openPendingCommissions = () => {
    setShowArchivedTrips(false); setTripState(""); setTripType(""); setTripPerson(""); setTripQuery(""); setTripFrom(""); setTripTo("");
    setTripBalance(""); setTripCommission(""); setCommissionPeriod(""); setCommissionQuery(""); setCommissionView("pending"); goToView("commissions");
  };
  const dashboardMetrics = [
    { label: "Novos pedidos", value: newLeads.length, note: `${leadsThisMonth} recebidos este mês`, icon: Inbox, tone: "sky", action: () => { setShowArchivedLeads(false); setSearch(""); setFollowupFilter(""); setLeadFilter("new"); goToView("pipeline"); } },
    { label: "Em acompanhamento", value: activeLeads.length, note: "Pedidos ainda não ganhos nem perdidos", icon: Users, tone: "teal", action: () => goToView("pipeline") },
    { label: "Propostas enviadas", value: sentProposalCount ?? "—", note: "À espera de resposta", icon: Send, tone: "violet", action: () => {
      setProposalId(""); setProposalTripId(""); setProposalContext(null); setProposalStatusFilter("sent"); goToView("proposals");
    } },
    { label: "Viagens ativas", value: activeTrips.length, note: "Em preparação, confirmadas ou em viagem", icon: Plane, tone: "blue", action: () => goToView("trips") },
    { label: "Tarefas atrasadas", value: overdueTasks, note: "Tarefas pendentes com prazo vencido", icon: ListTodo, tone: overdueTasks ? "rose" : "slate", action: () => { setCalendarKind("task"); setCalendarDay(today); goToView("calendar"); } },
    { label: "Documentos a verificar", value: expiryAlerts.length, note: "Vencidos ou a vencer nos próximos 30 dias", icon: FileWarning, tone: expiryAlerts.length ? "amber" : "slate", action: () => { setClientLanguage(""); setClientSearch(""); setClientFilter("documents"); setClientPageNumber(1); goToView("clients"); } },
    { label: "Seguimentos vencidos", value: overdueFollowups, note: "Pedidos com contacto por fazer", icon: Inbox, tone: "sky", action: () => {
      setShowArchivedLeads(false); setSearch(""); setLeadFilter(""); setFollowupFilter("overdue"); goToView("pipeline");
    } },
    { label: "Viagens com comissão por receber", value: financeListStatus === "ready" ? financeSummaries.filter(item=>!item.archived_at && item.status!=="cancelled" && hasOpenCommission(item)).length : "—", note: "Com saldo de comissão por receber", icon: ListTodo, tone: "amber", action: openPendingCommissions },
  ];

  const reservationGroups = [
    { label: "Orçamentos enviados sem pré-contratual", icon: Send, matches: (paid: boolean, trip: Trip, sent: Set<string>) =>
      !paid && trip.status === "planning" && sent.has("quote") && !sent.has("precontract") },
    { label: "Pós-contratuais a rever", icon: Inbox, matches: (paid: boolean, _trip: Trip, sent: Set<string>) =>
      paid && !sent.has("booking") },
    { label: "Roteiros por entregar", icon: ListTodo, matches: (paid: boolean, trip: Trip) =>
      paid && !trip.tasks.some(task => task.id === deliveryTaskId(trip.id) && task.completed) },
  ];
  const sentByTrip = new Map<string, Set<string>>();
  if (view === "dashboard") for (const message of flowMessages || []) {
    if (message.state !== "sent") continue;
    const sent = sentByTrip.get(message.trip_id) ?? new Set<string>();
    sent.add(message.template_key);
    sentByTrip.set(message.trip_id, sent);
  }
  const homeGroups = reservationGroups.map(group => ({
    ...group, pending: view === "dashboard" && flowMessages && financeListStatus === "ready"
      ? activeTrips.filter(trip => group.matches(Number(financeByTrip.get(trip.id)?.customer_net) > 0, trip, sentByTrip.get(trip.id) ?? new Set<string>()))
      : null,
  }));
  const laterEnd=addDays(today,14);
  const dashboardData=workData?.today===today?workData:null;
  const dashboardPayments=dashboardData?.payments?groupPayments(dashboardData.payments):null;
  const byTrip=new Map(trips.map(trip=>[trip.id,trip]));
  const tripDetail=(id:string)=>{const trip=byTrip.get(id);return trip?[trip.reference||"Sem localizador",trip.destination||"Viagem",tripClientName(trip,clients,leads)].join(" · "):"Viagem";};
  const priorities:DashboardPriority[] = view==="dashboard"?[
    ...(dashboardData?.contacts?.events||[]).flatMap(c=>{
      const trip=byTrip.get(c.trip_id);
      if(!trip||!showCustomerEvent(c.tab,trip,trip.tasks))return [];
      return [{id:c.id,date:c.tab==="communications"?today:c.date,title:c.title+" · "+dateLabel(c.date),detail:tripDetail(trip.id),kind:"followup" as const,target:{type:"trip" as const,id:trip.id,tripTab:c.tab}}];
    }),
    ...activeLeadFollowups(leads).filter(lead=>lead.follow_up_date!<=laterEnd).map(lead=>({id:"lead-"+lead.id,date:lead.follow_up_date!,title:"Seguimento · "+lead.full_name,detail:lead.destination||"Pedido de viagem",kind:"followup" as const,target:{type:"lead" as const,id:lead.id}})),
    ...currentTrips.filter(trip=>trip.status!=="cancelled").flatMap(trip=>trip.tasks.filter(task=>!task.completed&&task.due_at&&!task.source_service_id&&lisbonDay(task.due_at)<=laterEnd).map(task=>({id:"task-"+task.id,date:lisbonDay(task.due_at!),title:task.title,detail:tripDetail(trip.id),kind:"task" as const,target:{type:"trip" as const,id:trip.id,taskId:task.id}}))),
    ...activeBookingAlerts.filter(alert=>alert.target.type==="trip").flatMap(alert=>{
      const service=byTrip.get(alert.target.id)?.services.find(s=>s.id===alert.id);
      // A missing reservation/service date is not a deadline today.
      const date=alert.kind!=="Check-in"&&service&&!service.starts_on?null:alert.date;
      if(date&&date>laterEnd)return [];
      return [{id:"booking-"+alert.id,date,title:alert.kind+" · "+alert.title,detail:tripDetail(alert.target.id),kind:alert.kind==="Check-in"?"checkin" as const:"booking" as const,target:alert.target}];
    }),
    ...activeTrips.flatMap(trip=>[[trip.departure_date,"Partida"],[trip.return_date,"Regresso"]].flatMap(([date,label])=>date&&date>=today&&date<=laterEnd?[{id:label+"-"+trip.id,date,title:label+" da viagem",detail:tripDetail(trip.id),kind:"travel" as const,target:{type:"trip" as const,id:trip.id}}]:[])),
    ...activeTrips.filter(trip=>trip.departure_date&&trip.departure_date<=addDays(today,30)&&(!trip.return_date||trip.return_date>=today)).flatMap(trip=>expiryAlertsForTrip(trip,clients,documents,today).filter(alert=>alert.kind==="Passaporte"||alert.date<=(trip.return_date&&trip.return_date>addDays(today,30)?trip.return_date:addDays(today,30))).map(alert=>({id:"doc-"+trip.id+"-"+alert.id,date:trip.departure_date!>=today&&trip.departure_date!<alert.date?trip.departure_date!:alert.date,title:"Rever "+(alert.kind==="Passaporte"?"passaporte":"documento")+" · "+alert.title,detail:tripDetail(trip.id)+" · validade "+dateLabel(alert.date)+(trip.departure_date!>=today&&trip.departure_date!<alert.date?" · rever antes da partida":""),kind:"document" as const,target:alert.target}))),
    ...(dashboardData?.proposals||[]).filter(proposal=>(!proposal.trip_id||activeTrips.some(trip=>trip.id===proposal.trip_id))&&(!proposal.lead_id||activeLeads.some(lead=>lead.id===proposal.lead_id))).map(proposal=>({id:"proposal-"+proposal.id,date:proposal.valid_until,title:"Validade da proposta · "+proposal.title,detail:proposal.trip_id?tripDetail(proposal.trip_id):[proposal.destination,proposal.client_name].filter(Boolean).join(" · "),kind:"proposal" as const,target:{type:"proposal" as const,id:proposal.id}}))
  ].sort((a,b)=>(a.date||"9999").localeCompare(b.date||"9999")||a.title.localeCompare(b.title)):[];
  const tripAlertsForList = view === "trips" && focused?.type !== "trip" ? new Map(visibleTrips.map(trip => [trip.id,
    trip.archived_at || ["cancelled","completed"].includes(trip.status) ? [] : [
      ...bookingAlerts(trip, today, tripClock),
      ...tripContextAlerts(trip, today, expiryAlertsForTrip(trip, clients, documents, today), followUpForTrip(trip, leads))
        .filter(alert => alert.kind !== "Partida" && alert.kind !== "Regresso"),
    ].sort((a,b) => a.date.localeCompare(b.date))
  ])) : new Map<string, TripAlert[]>();
  const tripItems = (view === "trips" || view === "commissions") && focused?.type !== "trip" ? visibleTrips.map(trip => ({
    id: trip.id, destination: trip.destination || "Destino por definir", client: tripClientName(trip, clients, leads),
    dates: [trip.departure_date, trip.return_date].filter((date): date is string => Boolean(date)).map(dateLabel).join(" – ") || "Por definir",
    operator: trip.operator || "—", reference: trip.reference || "", flightLocators: flightLocatorSummary(trip.services),
    status: trip.archived_at ? "Arquivada" : tripStatuses.find(status=>status.id===trip.status)?.label || trip.status,
    editable:!trip.archived_at&&trip.status!=="cancelled",
    canPay:!trip.archived_at && trip.status!=="cancelled" && financeByTrip.get(trip.id)?.total_amount!=null,
    currency: trip.currency, total: trip.total_amount, gross: trip.gross_price ?? trip.total_amount, net: trip.net_price ?? null, finance: financeByTrip.get(trip.id),
    next: tripAlertsForList.has(trip.id) && !trip.archived_at && !["cancelled","completed"].includes(trip.status)
      ? tripNextAction(today, financeListStatus === "ready" ? financeByTrip.get(trip.id) : undefined, tripAlertsForList.get(trip.id)!) : undefined,
  })) : [];
  const tripBoardItems = boardVisible ? tripItems.map((item, index) => {
    const trip = visibleTrips[index];
    const alerts = tripAlertsForList.get(trip.id) ?? [];
    const flights = trip.services.filter(service => service.service_type === "flight").length;
    const hotels = trip.services.filter(service => service.service_type === "accommodation").length;
    return { ...item, stage: trip.status, flights, hotels, otherServices: trip.services.length - flights - hotels,
      completedTasks: trip.tasks.filter(task => task.completed).length, totalTasks: trip.tasks.length, alerts,
      activity: boardActivity ? boardActivity[trip.id] ?? { proposals: 0, emails: 0, documents: 0 } : undefined };
  }) : [];
  const activeTripFilters = [tripState, tripType, tripPerson, tripFrom, tripTo, tripBalance, tripCommission, showArchivedTrips].filter(Boolean).length;
  const tripFilters = <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4"><label className="text-sm">Estado<select className={inputClass} value={tripState} onChange={e=>setTripState(e.target.value)}><option value="">Todos</option>{tripStatuses.map(st=><option key={st.id} value={st.id}>{st.label}</option>)}</select></label>
    <label className="text-sm">Tipo<select className={inputClass} value={tripType} onChange={e=>setTripType(e.target.value)}><option value="">Todos</option>{Object.entries(travelTypeLabels).filter(([id])=>id!=="all").map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    <label className="text-sm">Cliente<select className={inputClass} value={tripPerson} onChange={e=>setTripPerson(e.target.value)}><option value="">Todos</option>{clients.map(c=><option key={c.id} value={c.id}>{c.full_name}</option>)}</select></label>
    <label className="text-sm">Partida desde<input type="date" className={inputClass} value={tripFrom} onChange={e=>setTripFrom(e.target.value)}/></label>
    <label className="text-sm">Partida até<input type="date" min={tripFrom} className={inputClass} value={tripTo} onChange={e=>setTripTo(e.target.value)}/></label>{view === "trips" && <label className="text-sm">Ordenar<select className={inputClass} value={tripSort} onChange={e=>setTripSort(e.target.value)}><option value="departure">Partida</option><option value="destination">Destino</option></select></label>}<button type="button" className={archiveButton} aria-pressed={showArchivedTrips} onClick={() => { setFocused(null); setShowArchivedTrips(!showArchivedTrips); }}>{showArchivedTrips ? "Voltar às viagens" : "Viagens arquivadas"}</button></div>;
  const financeFilters = <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Pagamentos<select className={inputClass} value={tripBalance} onChange={e=>setTripBalance(e.target.value)} disabled={financeListStatus!=="ready"}>
              <option value="">Todos</option><option value="pending">Com saldo em falta</option><option value="overdue">Com prestações em atraso</option>
            </select></label>
            {view !== "commissions" && <label className="text-sm">Comissão<select className={inputClass} value={tripCommission} onChange={e=>setTripCommission(e.target.value)} disabled={financeListStatus!=="ready"}>
              <option value="">Todas</option><option value="pending">Por regularizar</option><option value="collectible">Confirmadas por receber</option>
              <option value="discrepancy">Com divergência</option>
              {Object.entries(commissionStates).map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select></label>}
            {view==="commissions" && <label className="text-sm">Mês da confirmação da reserva
              <input type="month" className={inputClass} value={commissionPeriod} onChange={event=>setCommissionPeriod(event.target.value)}/>
            </label>}
          </div>;

  const searchNormalize=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  function searchWorkspace(query:string){
    const searchTerm=searchNormalize(query);
    return searchTerm.length>=2?[
      ...trips.map(trip=>({type:"trip" as const,id:trip.id,title:trip.destination||"Viagem",detail:[trip.reference,tripClientName(trip,clients,leads),trip.archived_at?"Arquivada":null].filter(Boolean).join(" · "),extra:[trip.extra_references,flightLocatorSummary(trip.services),...clients.filter(c=>trip.client_ids?.includes(c.id)||c.id===trip.client_id).map(c=>c.full_name)].filter(Boolean).join(" ")})),
      ...clients.map(client=>({type:"client" as const,id:client.id,title:client.full_name,detail:client.email||client.phone||"",extra:client.phone||""})),
      ...leads.map(lead=>({type:"lead" as const,id:lead.id,title:lead.full_name,detail:[lead.destination,lead.email,lead.archived_at?"Arquivado":null].filter(Boolean).join(" · "),extra:lead.phone||""}))
    ].filter(item=>searchTerm.split(/\s+/).every(word=>searchNormalize(item.title+" "+item.detail+" "+item.extra).includes(word))).sort((a,b)=>Number(searchNormalize(b.detail).startsWith(searchTerm))-Number(searchNormalize(a.detail).startsWith(searchTerm))):[];
  }
  return (
    <main data-theme={theme} className={`${styles.root} ${styles.shell} min-h-screen bg-slate-50 text-slate-900`}>
        <CrmWorkspaceNavigation view={view} ready={Boolean(token)&&!loading}
          links={<CrmHeaderShortcuts authorizedFetch={authorizedFetch} connected={Boolean(token)} />}
          moreTools={token ? <CrmIphoneWidgetSetup authorizedFetch={authorizedFetch} /> : null}
          search={searchWorkspace}
          onResult={item=>{
            if(item.type==="lead")goToView("pipeline");
            if(item.type==="client")setEditingClientId(null);
            openTarget({type:item.type,id:item.id});
          }}
          onCreate={action=>{
            switch(action){
              case "lead":setShowArchivedLeads(false);setShowLeadForm(true);goToView("pipeline");break;
              case "client":setShowClientForm(true);goToView("clients");break;
              case "trip":case "import":setShowArchivedTrips(false);setShowPdfImport(action==="import");setShowTripForm(action==="trip");goToView("trips");break;
              case "payment":openFinance("");break;
            }
          }}
          onNavigate={next => {
            if (next === "trips") setTripLayout("compact");
            if (next === "pipeline") setLeadBoard(false);
            if (next === "activity") setActivityContext(null);
            if (next === "proposals") { setProposalId(""); setProposalStatusFilter(""); setProposalTripId(""); setProposalContext(null); }
            if (next === "calendar") { setCalendarKind(""); setCalendarDay(""); }
            goToView(next);
          }}>

          <button type="button" onClick={toggleTheme} aria-pressed={theme==="dark"}>{theme==="dark"?<Sun size={16}/>:<Moon size={16}/>}{theme==="dark"?"Modo claro":"Modo escuro"}</button>
          {token&&<div><NasTools authorizedFetch={authorizedFetch}/></div>}
          <p className="mt-3 text-xs">Sessão · {user?.email}</p>
        </CrmWorkspaceNavigation>
        <section id="crm-content" className={styles.body} data-view={view}>
        {commissionRequest&&commissionTrip&&<CrmCommissionDialog
          key={commissionTrip.id+commissionRequest.mode} request={commissionRequest}
          destination={commissionTrip.destination||"Viagem"} reference={commissionTrip.reference||""}
          client={tripClientName(commissionTrip,clients,leads)} theme={theme} authorizedFetch={authorizedFetch}
          onChanged={refreshAfterFinance} onClose={()=>setCommissionRequest(null)}
          onServices={()=>focused?.type==="trip"&&focused.id===commissionTrip.id?showSection("services"):openTrip(commissionTrip.id,"services",undefined,"commissions")}
          insurance={onSaved=><CrmTripInsurance completed={commissionTrip.status==="completed"} tripId={commissionTrip.id} services={commissionTrip.services.filter(isAdditionalInsurance)}
            title={commissionTrip.reference||commissionTrip.destination||"Viagem"} authorizedFetch={authorizedFetch} onChanged={onSaved}/>}
        />}
        {error && !(view === "clients" && selectedClientEntry) && <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
        {(Object.keys(unavailable) as Dataset[]).map(key=>unavailable[key] && <p role="status" key={key} className="mb-2 text-sm">
          {{leads:"Pedidos",clients:"Clientes",trips:"Viagens",documents:"Documentos"}[key]} · {unavailable[key]==="pending"?"A carregar…":<>Dados indisponíveis ou desatualizados. <button className="underline" onClick={()=>void refresh(true,key)}>Tentar novamente</button></>}
        </p>)}
        {loading && <p className="rounded-xl bg-white p-8 text-sm text-slate-500">A carregar CRM…</p>}

        {!loading && focused && focused.type !== "trip" && focused.type !== "client" && <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-orange-200 bg-orange-50 p-3"><p className="text-sm text-orange-800">A mostrar a ficha selecionada.</p><button className="text-sm font-semibold underline" onClick={()=>setFocused(null)}>Ver todas as fichas</button></div>}
        {!loading && view === "proposals" && <CrmProposals key={proposalTripId + ":" + proposalStatusFilter + ":" + (requestOrigin?.id ?? "")} requestOrigin={requestOrigin ? { label: requestOrigin.label, onBack: returnToRequest } :
          tripProposalOrigin ? { label: tripProposalOrigin.label, backLabel: "Voltar à viagem", showList: true,
            onBack: () => openTrip(tripProposalOrigin.id, tripProposalOrigin.tab) } : undefined} initialStatus={proposalStatusFilter} authorizedFetch={authorizedFetch} clients={clients} leads={leads} trips={trips} initialId={proposalId} tripFilter={proposalTripId} initialContext={proposalContext} onChanged={refreshAfterFinance} onOpen={openTarget} onHistory={showHistory}/>}
        {!loading && view === "email-templates" && <CrmEmailTemplateEditor authorizedFetch={authorizedFetch} />}
        {!loading && view === "templates" && <CrmChecklistTemplates authorizedFetch={authorizedFetch} onChanged={quietRefresh}/>}
        {!loading && view === "activity" && <CrmActivity key={activityContext?.id||"all"} authorizedFetch={authorizedFetch} context={activityContext} onOpen={openTarget}/>}
        {!loading && view === "duplicates" && <CrmDuplicates authorizedFetch={authorizedFetch} clients={clients} onChanged={quietRefresh}/>}
        {!loading && view === "payments" && <CrmPayments authorizedFetch={authorizedFetch} tripId="" theme={theme}
          onReceipt={id=>reservationShortcut(id,"receipt")} onOpen={openFinance} onChanged={refreshAfterFinance} onOpenTrip={id=>openTarget({type:"trip",id})}/>}
        {!loading && view === "dashboard" && <>
          <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-sm text-slate-500">{dateLabel(today)}</p><h2 className="text-2xl font-bold">Início</h2></div>
            <div className="flex flex-wrap gap-2">
              <button className={archiveButton} onClick={() => { setShowClientForm(true); goToView("clients"); }}>Novo cliente</button>
              <button className={archiveButton} onClick={() => { setShowPdfImport(true); setShowTripForm(false); setPdfPreview(null); setPdfSource(null); goToView("trips"); }}>Importar orçamento</button>
              <button className={archiveButton} onClick={() => void Promise.all([refresh(), refreshFinance(), loadFlow(), loadWork()])}>Atualizar</button>
            </div>
          </header>
          <CrmAgenda today={today} payments={dashboardData?.payments??null} loading={workLoading}
            contactsUnavailable={!dashboardData?.contacts||dashboardData.contacts.partial}
            tripsUnavailable={!!unavailable.trips}
            priorities={priorities}
            pay={p=>{openTrip(p.trip_id,"payments");setTripPaymentFocus({due:p.due_on,id:p.id});}}
            open={openAgendaItem}/>
          <CrmBusinessOverview today={today} finance={financeSummaries} loading={workLoading || financeListStatus==="loading"}
            data={financeListStatus==="ready" ? dashboardData?.business ?? null : null}
            onOpen={id=>openTrip(id,"summary")} onCommissions={openPendingCommissions}
            onRetry={()=>void Promise.all([loadWork(),refreshFinance()])}/>
          {activeTrips.some(t=>t.status==="travelling")&&<div className="mb-3 flex flex-wrap items-center gap-2"><strong>Em viagem</strong>{activeTrips.filter(t=>t.status==="travelling").map(t=><button key={t.id} className={archiveButton} onClick={()=>openTrip(t.id)}>{t.destination} · {tripClientName(t,clients,leads)}</button>)}</div>}
          <section aria-label="Seguimento das reservas" className="mb-4 grid grid-cols-2 items-start gap-2 lg:grid-cols-4">
            <button type="button" onClick={dashboardMetrics[0].action} className="flex min-h-14 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left hover:border-orange-500"><Inbox className="size-4 shrink-0 text-orange-800"/><strong className="text-xl tabular-nums">{newLeads.length}</strong><span className="text-xs font-medium">Novos pedidos ↗</span></button>
            {homeGroups.map(({label,icon:Icon,pending})=><details key={label} className="rounded-xl border border-slate-200 bg-white">
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 hover:bg-slate-50"><Icon className="size-4 shrink-0 text-orange-800"/><strong className="text-xl tabular-nums">{pending?.length??"—"}</strong><span className="text-xs font-medium">{label} ▾</span></summary>
              <div className="border-t border-slate-200 px-3 py-2 text-sm">{pending?.length?pending.map(trip=><button type="button" key={trip.id} className="block w-full py-2 text-left underline" onClick={()=>label==="Orçamentos enviados sem pré-contratual"?openTripProposals(trip.id):openTrip(trip.id,"communications")}><strong>{trip.reference||"Sem localizador"}</strong> · {trip.destination||"Viagem"}<span className="block text-xs text-slate-500">{tripClientName(trip,clients,leads)}</span></button>):<p>{pending?"Sem viagens pendentes.":"Dados indisponíveis."}</p>}</div>
            </details>)}
          </section>
          {(dashboardData?.contacts===null||dashboardData?.contacts?.partial)&&<p role="status">Não foi possível verificar todos os contactos e respostas.</p>}
          <details className="mb-3"><summary className="cursor-pointer rounded-xl border border-slate-200 p-4 font-semibold">Todos os prazos e ações prioritárias</summary>
          <CrmWorkDashboard today={today} payments={dashboardPayments} paymentLoading={workLoading} proposalUnavailable={!workLoading&&dashboardData?.proposals==null} priorities={priorities}
            onOpen={(target,due)=>{if(target.type==="lead")goToView("pipeline");openTarget(target);if(due)setTripPaymentFocus({due});}} onPayments={()=>openFinance("")}
            onCalendar={()=>{setCalendarKind("");setCalendarDay("");goToView("calendar");}} onRetry={()=>void loadWork()}/>
          </details>
          <details><summary className="mb-4 cursor-pointer rounded-xl border border-slate-200 p-4 font-semibold">Ver indicadores e detalhe</summary>
          <section aria-label="Estado atual do negócio" className="mb-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {dashboardMetrics.map((metric) => {
              const Icon = metric.icon;
              const tones = metricToneClasses[metric.tone];
              return <button key={metric.label} type="button" onClick={metric.action} className={`group rounded-2xl border bg-gradient-to-br p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${tones.card}`}>
                <div className="flex items-start justify-between gap-3"><span className={`flex size-11 items-center justify-center rounded-2xl ${tones.icon}`}><Icon className="size-5" /></span><ArrowUpRight className="size-4 text-slate-300 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-slate-600" /></div>
                <p className={`mt-4 text-3xl font-bold tracking-tight ${tones.value}`}>{metric.value}</p>
                <p className="mt-1 font-semibold text-slate-800">{metric.label}</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">{metric.note}</p>
              </button>;
            })}
          </section>

          <div className="mb-6 grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-orange-800">Vista comercial</p><h3 className="mt-1 text-xl font-bold">Pipeline de pedidos</h3><p className="mt-1 text-sm text-slate-500">Cada cartão mostra quantos pedidos tens em cada fase.</p></div><button type="button" onClick={() => goToView("pipeline")} className="inline-flex items-center gap-1 text-sm font-semibold text-orange-800 hover:underline">Abrir Kanban <ArrowUpRight className="size-4" /></button></div>
              {currentLeads.length === 0 && <p className="mb-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">O pipeline está pronto. Os pedidos do formulário aparecerão aqui à medida que chegarem.</p>}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{leadStatuses.map((status) => { const count = currentLeads.filter((lead) => lead.status === status.id).length; const share = currentLeads.length ? Math.round((count / currentLeads.length) * 100) : 0; return <button key={status.id} type="button" onClick={() => goToView("pipeline")} className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 text-left transition hover:border-orange-300 hover:bg-white hover:shadow-sm"><div className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2"><span className={`size-2.5 shrink-0 rounded-full ${pipelineStageColors[status.id]}`} /><span className="truncate text-xs font-semibold text-slate-600">{status.label}</span></span><span className="text-lg font-bold text-slate-900">{count}</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full transition-all ${pipelineStageColors[status.id]}`} style={{ width: `${leads.length ? Math.max(count ? 8 : 0, share) : 0}%` }} /></div><p className="mt-2 text-[11px] text-slate-400">{share}% dos pedidos</p></button>; })}</div>
            </section>

            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-800">Vista operacional</p><h3 className="mt-1 text-xl font-bold">Estado das viagens</h3><p className="mt-1 text-sm text-slate-500">Acompanha o percurso de cada viagem.</p></div><button type="button" onClick={() => goToView("trips")} className="inline-flex items-center gap-1 text-sm font-semibold text-orange-800 hover:underline">Ver viagens <ArrowUpRight className="size-4" /></button></div>
              <div className="space-y-3">{tripStageCounts.map((status) => { const share = trips.length ? Math.round((status.count / trips.length) * 100) : 0; const statusTone = status.id === "completed" ? "bg-emerald-500" : status.id === "cancelled" ? "bg-slate-400" : status.id === "travelling" ? "bg-blue-500" : status.id === "confirmed" ? "bg-orange-500" : "bg-amber-500"; return <button key={status.id} type="button" onClick={() => goToView("trips")} className="group w-full rounded-xl px-2 py-2 text-left transition hover:bg-slate-50"><span className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 text-sm font-medium text-slate-700"><span className={`size-2.5 rounded-full ${statusTone}`} />{status.label}</span><span className="text-sm font-bold text-slate-900">{status.count}<span className="ml-2 text-xs font-normal text-slate-400">{share}%</span></span></span><span className="mt-2 block h-2 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full ${statusTone}`} style={{ width: `${trips.length ? Math.max(status.count ? 5 : 0, (status.count / maxTripStageCount) * 100) : 0}%` }} /></span></button>; })}</div>
              <div className="mt-4 flex items-center gap-2 rounded-xl bg-blue-50 px-3 py-2.5 text-xs text-blue-900"><Plane className="size-4 shrink-0" /><span>{activeTrips.length} {activeTrips.length === 1 ? "viagem ativa" : "viagens ativas"} · {upcomingDepartures.length} partida(s) nos próximos 30 dias</span></div>
            </section>
          </div>

          <div className="mb-6 grid gap-6 xl:grid-cols-3">
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 xl:col-span-1">
              <div className="mb-4 flex items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-violet-800">Agenda</p><h3 className="mt-1 text-lg font-bold">Próximos 14 dias</h3></div><button type="button" onClick={() => { setCalendarKind(""); setCalendarDay(""); goToView("calendar"); }} aria-label="Abrir calendário" className="rounded-xl bg-violet-50 p-2 text-violet-800 transition hover:bg-violet-100"><CalendarDays className="size-5" /></button></div>
              {dueItems.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">Sem tarefas ou marcos próximos. A agenda aparecerá aqui quando definires prazos.</p> : <ol className="space-y-2.5">{dueItems.map((item, index) => { const days = daysUntilDate(item.date); return <li key={`${item.date}-${item.title}-${index}`}><button type="button" onClick={()=>openTarget(item.target)} className="flex w-full gap-3 rounded-2xl bg-slate-50 p-3 text-left hover:bg-slate-100"><span className={`flex min-h-10 min-w-10 items-center justify-center rounded-xl px-2 text-xs font-bold ${days < 0 ? "bg-rose-100 text-rose-800" : days === 0 ? "bg-amber-100 text-amber-900" : "bg-orange-100 text-orange-900"}`}>{days < 0 ? "!" : days === 0 ? "Hoje" : `${days}d`}</span><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{item.title}</p><p className="mt-0.5 truncate text-xs text-slate-500">{item.detail} · {dateLabel(item.date)}</p></div></button></li>; })}</ol>}
              <button type="button" onClick={() => { setCalendarKind(""); setCalendarDay(""); goToView("calendar"); }} className="mt-4 w-full rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-orange-700 hover:text-orange-800">Abrir calendário</button>
            </section>

            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 xl:col-span-1">
              <div className="mb-4 flex items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-sky-800">Entrada de pedidos</p><h3 className="mt-1 text-lg font-bold">Mais recentes</h3></div><button type="button" onClick={() => goToView("pipeline")} aria-label="Abrir Kanban comercial" className="rounded-xl bg-sky-50 p-2 text-sky-800 transition hover:bg-sky-100"><ArrowUpRight className="size-5" /></button></div>
              {recentLeads.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">Ainda não há pedidos registados.</p> : <ul className="divide-y divide-slate-100">{recentLeads.map((lead) => <li key={lead.id}><button type="button" onClick={() => { setSelected(lead); setSaved(false); }} className="flex w-full items-center justify-between gap-3 py-3 text-left transition hover:bg-slate-50"><span className="min-w-0"><span className="block truncate font-semibold text-slate-900">{lead.full_name}</span><span className="mt-1 block truncate text-xs text-slate-500">{lead.destination || "Destino por definir"} · {dateLabel(lead.created_at)}</span></span><span className="shrink-0 rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-900">{leadStatuses.find((status) => status.id === lead.status)?.label}</span></button></li>)}</ul>}
              <button type="button" onClick={() => goToView("pipeline")} className="mt-4 w-full rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-orange-700 hover:text-orange-800">Ver todos os pedidos</button>
            </section>

            <section className={`rounded-3xl border p-5 shadow-sm sm:p-6 xl:col-span-1 ${hasDocumentWarnings ? "border-amber-300 bg-white" : "border-slate-200 bg-white"}`}>
              <div className="mb-4 flex items-center justify-between gap-3"><div><p className={`text-xs font-bold uppercase tracking-[0.16em] ${hasDocumentWarnings ? "text-amber-800" : "text-emerald-800"}`}>Proteção dos viajantes</p><h3 className="mt-1 text-lg font-bold">Documentação</h3></div><span className={`flex size-10 items-center justify-center rounded-xl ${hasDocumentWarnings ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{hasDocumentWarnings ? <FileWarning className="size-5" /> : <ShieldCheck className="size-5" />}</span></div>
              {passportWarnings.length > 0 && <ul className="mb-3 space-y-2">{passportWarnings.map(({trip,alert}) => <li key={trip.id + alert.id}>
                <button type="button" className="w-full rounded-xl border border-amber-300 bg-amber-50 p-3 text-left text-sm text-slate-900 hover:bg-amber-100" onClick={() => openTrip(trip.id)}>
                  <strong>Rever passaporte · {trip.reference || trip.destination}</strong><span className="block">{alert.title}</span>
                </button></li>)}</ul>}
              {docsUnavailable ? <p>Verificação de documentos indisponível.</p> : expiryAlerts.length === 0 ? !passportWarnings.length && <div className="rounded-2xl border border-dashed border-emerald-200 bg-emerald-50 p-4"><p className="font-semibold text-emerald-900">Tudo em dia</p><p className="mt-1 text-sm text-emerald-800">Sem documentos vencidos ou a vencer nos próximos 30 dias.</p></div> : <><p className="mb-3 text-sm text-amber-900">{expiryAlerts.length} {expiryAlerts.length === 1 ? "documento requer" : "documentos requerem"} atenção.</p><ul className="space-y-2">{expiryAlerts.slice(0, 5).map(({ document, client: documentClient, days }) => <li key={document.id}><button type="button" onClick={() => openTarget({type:"client",id:document.client_id})} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-white px-3 py-2.5 text-left hover:bg-slate-100"><span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-900">{documentClient?.full_name || "Cliente"}</span><span className="mt-0.5 block text-xs text-slate-500">{documentTypeLabels[document.document_type]} · {dateLabel(document.expires_on)}</span></span><span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${days < 0 ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-900"}`}>{days < 0 ? `Vencido ${Math.abs(days)}d` : days === 0 ? "Hoje" : `${days}d`}</span></button></li>)}</ul>{expiryAlerts.length > 5 && <p className="mt-3 text-xs text-slate-500">Mais {expiryAlerts.length - 5} documentos na secção Clientes.</p>}</>}
              <p className="mt-3 text-xs text-slate-500">Os números/IDs dos documentos não aparecem no dashboard.</p><button type="button" onClick={() => goToView("clients")} className="mt-3 w-full rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-orange-700 hover:text-orange-800">Ver clientes</button>
            </section>
          </div>

          {!!activeBookingAlerts.length && <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="font-bold">Reservas e check-ins</h3>
            <ul className="mt-2 divide-y divide-slate-200">{activeBookingAlerts.map(alert => <li key={alert.id}>
              <button type="button" className="min-h-11 w-full py-2 text-left text-sm" onClick={() => openTarget(alert.target)}>
                <span className="font-semibold text-orange-800">{alert.kind} · {alert.title}</span>
                <span className="ml-2 text-slate-600">{alert.destination}</span>
              </button>
            </li>)}</ul>
          </section>}
          
          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-800">Operação de viagens</p><h3 className="mt-1 text-xl font-bold">Partidas nos próximos 30 dias</h3><p className="mt-1 text-sm text-slate-500">Viagens ativas com uma data de partida próxima.</p></div><button type="button" onClick={() => goToView("trips")} className="inline-flex items-center gap-1 text-sm font-semibold text-orange-800 hover:underline">Gerir viagens <ArrowUpRight className="size-4" /></button></div>{upcomingDepartures.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">Não há partidas marcadas para os próximos 30 dias.</p> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{upcomingDepartures.map((trip) => <article key={trip.id} className="rounded-2xl border border-blue-100 bg-gradient-to-br from-white to-blue-50 p-4"><p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-blue-800"><Plane className="size-4" />{dateLabel(trip.departure_date!)}</p><h4 className="mt-2 font-bold text-slate-900">{trip.destination || "Destino por definir"}</h4><p className="mt-1 text-sm text-slate-600">{tripClientName(trip, clients, leads)}</p><span className="mt-3 inline-flex rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-blue-900 ring-1 ring-blue-100">{tripStatuses.find((status) => status.id === trip.status)?.label}</span></article>)}</div>}</section>
          </details>
        </>}

        {!loading && view === "pipeline" && <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4"><div><h2 className="text-lg font-semibold">Pedidos</h2>{leadBoard&&<p className="text-sm text-slate-500">Arrasta os pedidos entre fases ou muda a fase no cartão. Seleciona um cartão para ver os detalhes.</p>}</div><div className="flex flex-wrap items-center gap-3"><button type="button" className="rounded-full bg-orange-800 px-4 py-2 text-sm font-semibold text-white" onClick={() => { setShowArchivedLeads(false); setShowLeadForm(open => !open); }}>Novo pedido</button><span className="text-sm text-slate-500">{visibleLeads.length} {visibleLeads.length === 1 ? "pedido" : "pedidos"}</span><button type="button" className={archiveButton} aria-pressed={showArchivedLeads} onClick={() => setShowArchivedLeads(!showArchivedLeads)}>{showArchivedLeads ? "Voltar aos pedidos" : "Pedidos arquivados"}</button>{!showArchivedLeads&&<button type="button" className={archiveButton} onClick={()=>setLeadBoard(!leadBoard)}>{leadBoard?"Ver lista":"Ver Kanban"}</button>}</div></div>
          <div className={styles.query}><label className="w-full"><span className="sr-only">Pesquisar pedidos</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar nome, email ou destino" className={inputClass} /></label></div>
          {showLeadForm && !showArchivedLeads && <CrmManualLeadForm<Lead> clients={clients} authorizedFetch={authorizedFetch}
            onCancel={() => setShowLeadForm(false)} onSaved={lead => {
              setLeadFilter(""); setFollowupFilter(""); setSearch(""); manualLeadSaved(lead);
            }} />}
          {leads.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-sm text-slate-600">Ainda não há pedidos. Podes registar um pedido recebido fora do formulário.</p>}
          <div className="mb-5 grid gap-3 sm:grid-cols-3"><label className="text-sm">Fase<select value={leadFilter} onChange={e=>setLeadFilter(e.target.value)} className={inputClass}><option value="">Todas</option>{leadStatuses.map(st=><option key={st.id} value={st.id}>{st.label}</option>)}</select></label><label className="text-sm">Próximo contacto<select value={followupFilter} onChange={e=>setFollowupFilter(e.target.value)} className={inputClass}><option value="">Todos</option><option value="overdue">Atrasado</option><option value="upcoming">Hoje ou futuro</option><option value="none">Sem data</option></select></label><label className="text-sm">Ordenar<select value={leadSort} onChange={e=>setLeadSort(e.target.value)} className={inputClass}><option value="newest">Mais recentes</option><option value="oldest">Mais antigos</option><option value="name">Nome</option></select></label></div>
          {!showArchivedLeads && leadMove && <p role="status" className="mb-3 text-sm font-medium text-emerald-800">
            Pedido movido para «{leadStatuses.find(stage => stage.id === leadMove.status)?.label}».
          </p>}
          {showArchivedLeads ? <ul aria-label="Pedidos arquivados" className="grid gap-3 sm:grid-cols-2">
            {visibleLeads.map(lead => <li key={lead.id}><button type="button" onClick={() => openTarget({ type: "lead", id: lead.id })} className="w-full rounded-xl border border-slate-200 bg-white p-4 text-left">
              <span className="block font-semibold">{lead.full_name}</span>
              <span className="block text-sm text-slate-600">{lead.destination || "Destino por definir"} · {leadStatuses.find(status => status.id === lead.status)?.label}</span>
            </button>{leadActions(lead)}</li>)}
            {!visibleLeads.length && <li className="text-sm text-slate-600">Sem pedidos arquivados para estes filtros.</li>}
          </ul> : !leadBoard?<ul aria-label="Lista de pedidos" className={styles.rows}>
          {visibleLeads.map(lead=>{const action=leadNextAction(lead);return <li key={lead.id} className={styles.record}>
            <button type="button" className="text-left" onClick={()=>openTarget({type:"lead",id:lead.id})}><strong className={styles.name}>{lead.full_name}</strong><small>{lead.destination||"Destino por definir"} · {lead.adults+(lead.children_ages?.length??0)} {lead.adults+(lead.children_ages?.length??0)===1?"viajante":"viajantes"}</small></button>
            <div><small>Fase</small>{leadStatuses.find(stage=>stage.id===lead.status)?.label}</div>
            <div><small>Próximo contacto</small><span className={lead.follow_up_date&&lead.follow_up_date<=today?"font-bold text-orange-800":""}>{lead.follow_up_date?dateLabel(lead.follow_up_date):"Por marcar"}</span></div>
            <div><div className={styles.actions}><button onClick={()=>openTarget({type:"lead",id:lead.id})}>Abrir</button>{action&&<button disabled={movingLeadId!==null} onClick={()=>runLeadAction(lead,action)}>{action.label}</button>}</div>
              {leadActions(lead)}
            </div>
          </li>})}
          {!visibleLeads.length&&leads.length>0&&<li>Sem pedidos para estes filtros.</li>}</ul> : <div ref={pipelineBoard} aria-label="Quadro Kanban de pedidos" className="grid auto-cols-[minmax(270px,310px)] grid-flow-col grid-rows-1 gap-4 overflow-x-auto pb-4">{leadStatuses.filter(stage=>stage.id!=="quote_sent").map((status) => {
            const columnLeads = visibleLeads.filter((lead) => lead.status === status.id || (status.id==="awaiting_reply" && lead.status==="quote_sent"));
            return <section key={status.id} aria-label={status.label} onDragOver={(event) => { event.preventDefault(); setDropTargetStatus(status.id); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTargetStatus((current) => current === status.id ? null : current); }} onDrop={(event) => { event.preventDefault(); const leadId = event.dataTransfer.getData("text/plain") || draggingLeadId; if (leadId) void moveLead(leadId, status.id); setDropTargetStatus(null); }} className={`min-h-[440px] rounded-2xl border p-3 transition-colors ${dropTargetStatus === status.id ? "border-orange-700 bg-orange-50 ring-2 ring-orange-700/20" : "border-slate-200 bg-slate-100/70"}`}><div className="mb-3 flex items-center justify-between px-1"><h3 className="text-sm font-semibold">{status.label}</h3><span className="rounded-full bg-white px-2.5 py-1 text-xs text-slate-600">{columnLeads.length}</span></div><div className="space-y-3">{columnLeads.map((lead) => <article key={lead.id} id={"crm-lead-card-" + lead.id} draggable={movingLeadId !== lead.id} onDragStart={(event) => { setDraggingLeadId(lead.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", lead.id); }} onDragEnd={() => { setDraggingLeadId(null); setDropTargetStatus(null); }} className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-orange-700 hover:shadow ${draggingLeadId === lead.id ? "opacity-50" : ""} ${movingLeadId === lead.id ? "opacity-60" : "cursor-grab active:cursor-grabbing"}`}><div className="flex items-start justify-between gap-2"><button type="button" onClick={() => { setSelected(lead); setSaved(false); }} className="min-w-0 text-left"><span className="block truncate font-semibold text-slate-900">{lead.full_name}</span><span className="mt-1 block truncate text-sm text-slate-600">{lead.destination || "Destino por definir"}</span></button><span aria-hidden="true" className="text-slate-300">⠿</span></div><div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500"><span>{lead.adults} {lead.adults === 1 ? "adulto" : "adultos"}{lead.children_ages.length ? ` · ${lead.children_ages.length} criança(s)` : ""}</span>{lead.date_flexible && <span className="rounded-md bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">Datas flexíveis</span>}{lead.budget && <span>{budgetLabels[lead.budget] || lead.budget}</span>}</div><p className="mt-3 text-xs text-slate-400">{dateLabel(lead.created_at)}</p><label className="mt-3 block text-xs font-medium text-slate-500">Mover para<select value={lead.status} disabled={movingLeadId === lead.id} onChange={(event) => void moveLead(lead.id, event.target.value as LeadStatus)} aria-label={`Mover ${lead.full_name} para outra fase`} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-orange-700 focus:outline-none">{leadStatuses.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>{(() => {
              const action = leadNextAction(lead);
              return action && <button type="button" disabled={movingLeadId !== null}
                className="mt-3 min-h-10 rounded-lg border border-orange-200 bg-orange-50 px-3 text-left text-xs font-semibold text-orange-900 disabled:opacity-50"
                onClick={() => runLeadAction(lead, action)}>{action.label}</button>;
            })()}{leadActions(lead)}</article>)}{columnLeads.length === 0 && <div className={`rounded-xl border border-dashed p-4 text-center text-xs ${dropTargetStatus === status.id ? "border-orange-500 bg-white text-orange-800" : "border-slate-300 text-slate-400"}`}>{dropTargetStatus === status.id ? "Larga aqui para mover" : "Sem pedidos nesta fase"}</div>}</div></section>;
          })}</div>}
        </>}

        {!loading && view === "clients" && <>
          <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div><h2 className="text-xl font-bold">Clientes</h2><p className="text-sm text-slate-500">{clients.length} {clients.length === 1 ? "cliente registado" : "clientes registados"}</p></div>
            <button type="button" aria-expanded={showClientForm} onClick={() => setShowClientForm(open => !open)} className="rounded-full bg-orange-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-900">{showClientForm ? "Fechar formulário" : "Adicionar cliente"}</button>
          </header>
          {showClientForm && <CrmNewClientForm authorizedFetch={authorizedFetch} saving={saving} onSave={createClient} />}
          <div className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
            <div className="flex flex-wrap gap-2" aria-label="Atalhos de clientes">
              {[{value:"", label:"Todos", count:clients.length}, {value:"booked", label:"Com viagem marcada", count:clientTravelCount}, {value:"documents", label:"Documentos a rever", count:clientDocumentCount}].map(option =>
                <button key={option.value} type="button" aria-pressed={clientFilter === option.value}
                  className={clientFilter === option.value ? "rounded-full bg-orange-800 px-3 py-1.5 text-xs font-semibold text-white" : "rounded-full border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"}
                  onClick={() => {setClientPageNumber(1); setClientFilter(option.value);}}>{option.label} · {option.count}</button>)}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(14rem,2fr)_1fr_1.25fr_1fr]">
              <label className="text-sm">Pesquisar<input type="search" autoComplete="off" value={clientSearch} onChange={event => {setClientSearch(event.target.value); setClientPageNumber(1);}} placeholder="Nome, email, telefone ou localizador" className={inputClass} /></label>
              <label className="text-sm">Idioma<select value={clientLanguage} onChange={event => {setClientLanguage(event.target.value); setClientPageNumber(1);}} className={inputClass}><option value="">Todos</option><option value="pt">Português</option><option value="en">English</option><option value="fr">Français</option></select></label>
              <label className="text-sm">Situação<select value={clientFilter} onChange={event => {setClientFilter(event.target.value); setClientPageNumber(1);}} className={inputClass}><option value="">Todos</option><option value="booked">Com viagem marcada</option><option value="travelled">Com viagens associadas</option><option value="documents">Documentos a rever</option><option value="expiring">Documentos vencidos ou a vencer em 30 dias</option></select></label>
              <label className="text-sm">Ordenar<select value={clientSort} onChange={event => {setClientSort(event.target.value); setClientPageNumber(1);}} className={inputClass}><option value="name">Nome</option><option value="newest">Mais recentes</option></select></label>
            </div>
          </div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p role="status" className="text-sm text-slate-600">{visibleClients.length ? `${directoryPage.start+1}–${directoryPage.end} de ${visibleClients.length}` : "0 resultados"}</p>
            {(clientSearch || clientFilter || clientLanguage || clientSort !== "name") && <button type="button" className="text-sm font-semibold text-orange-800 underline" onClick={() => {setClientSearch(""); setClientFilter(""); setClientLanguage(""); setClientSort("name"); setClientPageNumber(1);}}>Limpar filtros</button>}
          </div>
          {!directoryPage.items.length ? <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">{clients.length ? "Não encontrei clientes com esta pesquisa e estes filtros." : "Ainda não há clientes. Usa «Adicionar cliente» para registar o primeiro."}</p> :
          <section aria-label="Lista de clientes" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div aria-hidden="true" className="hidden gap-4 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-500 md:grid md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)]"><span>Cliente</span><span>Contacto</span><span>Próxima viagem</span><span>Atenção</span></div>
            <ul className="divide-y divide-slate-200">{directoryPage.items.map(({client,next,flags}) =>
              <li key={client.id} className="grid w-full min-w-0 items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-orange-700 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)]"
                  >
                  <button type="button" aria-haspopup="dialog" className={styles.name} onClick={()=>openTarget({type:"client",id:client.id})}>{client.full_name}</button>
                  <span className="break-words text-sm text-slate-600">{client.email || client.phone || "Sem contacto"}</span>
                  <span className="break-words text-sm text-slate-600">{next ? <button className="text-left font-medium hover:underline" aria-label={"Abrir viagem de "+client.full_name+" · "+next.destination} onClick={()=>openTrip(next.id)}>{next.destination || next.reference || "Destino por definir"}<span className="ml-1 text-xs text-slate-500">{next.status === "travelling" ? "· Em viagem" : next.departure_date ? "· "+dateLabel(next.departure_date) : "· Sem data"}</span> ↗</button> : <span className="hidden md:inline">—</span>}</span>
                  <span className="flex flex-wrap gap-1">
                    {flags.expired && <span className="rounded-md bg-red-50 px-2 py-1 text-xs font-semibold text-red-800">Documento vencido</span>}
                    {flags.expiring && <span className="rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">Vence em breve</span>}
                    {flags.passportReview && <span className="rounded-md bg-orange-50 px-2 py-1 text-xs font-semibold text-orange-800">Rever validade para a viagem</span>}
                  </span>
              </li>)}
            </ul>
          </section>}
          {directoryPage.count > 1 && <nav aria-label="Paginação de clientes" className="mt-4 flex items-center justify-between gap-2">
            <button type="button" className={archiveButton+" disabled:opacity-40"} disabled={directoryPage.page === 1} onClick={() => setClientPageNumber(directoryPage.page-1)}>Anterior</button>
            <span className="text-sm text-slate-600">Página {directoryPage.page} de {directoryPage.count}</span>
            <button type="button" className={archiveButton+" disabled:opacity-40"} disabled={directoryPage.page === directoryPage.count} onClick={() => setClientPageNumber(directoryPage.page+1)}>Seguinte</button>
          </nav>}
          {selectedClientEntry && [selectedClientEntry].map(({ client, trips: clientTrips, leads: clientLeads, documents: clientDocuments, passportReviewTrip }) => {
            const birthDate = client.birth_date ? localDateInput(client.birth_date).split("-").reverse().join("/") : "";
            return <CrmClientDrawer key={client.id} saving={saving} error={error} onClose={() => {setFocused(null); setEditingClientId(null); setError("");}}>
              <article id={"client-"+client.id} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><h3 id="crm-client-drawer-title" className="min-w-0 break-words text-lg font-semibold">{client.full_name}</h3><CopyClientField label="nome" value={client.full_name} /></div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                    <span className="min-w-0 break-all">{client.email || "Sem email"}</span>
                    {client.email && <CopyClientField label="email" value={client.email} />}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                    <span>{client.phone || "Sem telefone"}</span>
                    {client.phone && <CopyClientField label="telemóvel" value={client.phone} />}
                  </div>
                  {client.nif && <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                    <span>NIF: {client.nif}</span>
                    <CopyClientField label="NIF" value={client.nif} />
                  </div>}
                  {client.address && <div className="mt-1 flex flex-wrap items-start gap-2 text-sm text-slate-600">
                    <span className="whitespace-pre-line break-words">Morada: {client.address}</span>
                    <CopyClientField label="morada" value={client.address} />
                  </div>}
                  {client.birth_date && <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                    <span>Nascimento: <time dateTime={client.birth_date}>{birthDate}</time></span>
                    <CopyClientField label="data de nascimento" value={birthDate} />
                  </div>}
                  <p className="mt-2 text-xs text-slate-400">Idioma: {client.language.toUpperCase()} · Cliente desde {dateLabel(client.created_at)}</p>
                </div>
                {editingClientId !== client.id && <div className="flex shrink-0 gap-2"><button type="button" onClick={() => setEditingClientId(client.id)} className="rounded-full border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Editar</button><button type="button" disabled={saving} onClick={() => void deleteClient(client)} className="rounded-full border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">Apagar</button></div>}
              </div>
              {editingClientId === client.id && <form onSubmit={(event) => void saveClient(event, client)} className="mt-4 grid gap-3 rounded-xl border border-orange-100 bg-orange-50/50 p-4 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-semibold">Nome completo *<input name="full_name" required minLength={2} maxLength={160} defaultValue={client.full_name} className={inputClass} /></label>
                <label className="space-y-1 text-xs font-semibold">Data de nascimento<input name="birth_date" type="date" max={localToday()} defaultValue={client.birth_date||""} className={inputClass} /></label>
                <label className="space-y-1 text-xs font-semibold">Email<input name="email" type="email" maxLength={254} defaultValue={client.email || ""} className={inputClass} /></label>
                <label className="space-y-1 text-xs font-semibold">Telefone<input name="phone" type="tel" maxLength={40} defaultValue={client.phone || ""} className={inputClass} /></label>
                <label className="space-y-1 text-xs font-semibold">Idioma<select name="language" defaultValue={client.language} className={inputClass}><option value="pt">Português</option><option value="en">English</option><option value="fr">Français</option></select></label>
                <CrmClientBillingFields inputClass={inputClass} labelClass="space-y-1 text-xs font-semibold" nif={client.nif} address={client.address} />
                <label className="space-y-1 text-xs font-semibold sm:col-span-2">Notas internas<textarea name="internal_notes" rows={3} maxLength={4000} defaultValue={client.internal_notes || ""} className={inputClass} /></label>
                <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setEditingClientId(null)} className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700">Cancelar</button><button disabled={saving} className="rounded-full bg-orange-800 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60">{saving ? "A guardar…" : "Guardar alterações"}</button></div>
              </form>}
              {!editingClientId || editingClientId !== client.id ? <>{client.internal_notes && <p className="mt-3 whitespace-pre-wrap text-sm text-slate-600">{client.internal_notes}</p>}
                <section className="mt-4 rounded-xl bg-slate-50 p-3"><h4 className="text-sm font-semibold">Relação com o cliente</h4><div className="mt-2 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-white px-3 py-1.5 font-medium text-slate-700 ring-1 ring-slate-200">{clientTrips.length} {clientTrips.length === 1 ? "viagem" : "viagens"}</span><span className="rounded-full bg-white px-3 py-1.5 font-medium text-slate-700 ring-1 ring-slate-200">{clientLeads.length} {clientLeads.length === 1 ? "pedido comercial" : "pedidos comerciais"}</span></div>
                  {(clientTrips.length > 0 || clientLeads.length > 0) && <ul className="mt-3 space-y-2">{clientTrips.map((trip) => <li key={trip.id} className="flex items-start justify-between gap-2 text-xs"><button className="text-left font-medium text-orange-800 underline" onClick={()=>openTarget({type:"trip",id:trip.id})}>{trip.destination || "Destino por definir"}{trip.reference ? ` · ${trip.reference}` : ""}</button><span className="shrink-0 text-slate-500">{tripStatuses.find((status) => status.id === trip.status)?.label}</span></li>)}{clientLeads.map((lead) => <li key={lead.id} className="flex items-start justify-between gap-2 text-xs"><button className="text-left font-medium text-orange-800 underline" onClick={()=>openTarget({type:"lead",id:lead.id})}>Pedido · {lead.destination || "Destino por definir"}</button><span className="shrink-0 text-slate-500">{leadStatuses.find((status) => status.id === lead.status)?.label}</span></li>)}</ul>}</section>
              </> : null}
              <section className="mt-5 border-t border-slate-200 pt-4"><h4 className="text-sm font-semibold">Documentação</h4>
                {passportReviewTrip?.return_date && <p className="my-2 rounded-lg bg-orange-50 p-2 text-sm text-orange-800">
                  Rever a validade do passaporte para <button type="button" className="font-semibold underline" onClick={()=>openTarget({type:"trip",id:passportReviewTrip.id})}>{passportReviewTrip.destination || passportReviewTrip.reference || "a viagem marcada"}</button>. O prazo de referência deste CRM é {dateLabel(passportReviewLimit(passportReviewTrip.return_date))} (seis meses após o regresso).
                </p>}
                <CrmDocumentScanner client={client} authorizedFetch={authorizedFetch} onSaved={({client:updated,document})=>{
                  setClients(current=>current.map(entry=>entry.id===updated.id?{...entry,...updated}:entry));
                  setDocuments(current=>[...current.filter(entry=>entry.id!==document.id),document].sort((a,b)=>a.expires_on.localeCompare(b.expires_on)));
                }}/>
                <div className="mt-3 space-y-3">
                  {clientDocuments.map(document => {
                    const expiry = localDateInput(document.expires_on).split("-").reverse().join("/");
                    return <div key={document.id + ":" + document.updated_at} className="min-w-0 space-y-3 rounded-xl bg-slate-50 p-3">
                      <dl className="space-y-2">
                        <div><dt className="text-xs font-semibold text-slate-600">Tipo</dt><dd className="text-sm font-semibold">{documentTypeLabels[document.document_type]}</dd></div>
                        <div><dt className="text-xs font-semibold text-slate-600">Número/ID</dt><dd className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="min-w-0 break-all font-semibold">{document.document_number}</span>
                          <CopyClientField label="número do documento" value={document.document_number} />
                        </dd></div>
                        <div><dt className="text-xs font-semibold text-slate-600">Validade</dt><dd className="flex flex-wrap items-center gap-2 text-sm">
                          <time dateTime={document.expires_on} className="font-semibold">{expiry}</time>
                          <CopyClientField label="data de validade" value={expiry} />
                        </dd></div>
                      </dl>
                      <details className="border-t border-slate-200 pt-2">
                        <summary className="cursor-pointer text-sm font-semibold text-orange-800">Editar documento</summary>
                        <div className="mt-3">
                          <ClientDocumentForm document={document} saving={saving || !!unavailable.documents}
                            onSubmit={event => void saveClientDocument(event, client.id, document)}
                            onDelete={() => void deleteClientDocument(document)} />
                        </div>
                      </details>
                    </div>;
                  })}
                </div>
                <details className="mt-3 rounded-xl border border-dashed border-slate-300 p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-orange-800">Adicionar documento manualmente</summary>
                  <div className="mt-3"><ClientDocumentForm saving={saving || !!unavailable.documents} onSubmit={event => void saveClientDocument(event, client.id)} /></div>
                </details>
                <p className="mt-2 text-xs text-slate-500">O número/ID é visível apenas nesta área CRM protegida.</p>
              </section>
              <CrmDriveDocuments authorizedFetch={authorizedFetch} clientId={client.id} title={client.full_name} />
              <div className="mt-5 flex flex-wrap gap-2"><button type="button" className="rounded-full border border-slate-300 px-4 py-2 text-sm" onClick={()=>newProposal({type:"client",id:client.id,label:client.full_name})}>Nova proposta</button><button type="button" className="rounded-full border border-slate-300 px-4 py-2 text-sm" onClick={()=>showHistory({type:"client",id:client.id,label:client.full_name})}>Histórico</button><button type="button" onClick={() => { setShowPdfImport(false); setPdfPreview(null); setPdfSource(null); setShowTripForm(true); goToView("trips"); }} className="rounded-full border border-orange-800 px-4 py-2 text-sm font-semibold text-orange-800 hover:bg-orange-50">Adicionar viagem</button>{clientLeads.length > 0 && <button type="button" onClick={() => goToView("pipeline")} className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Ver pedidos</button>}</div>
              </article>
            </CrmClientDrawer>;
          })}
        </>}

        {!loading && (view === "trips" || view === "commissions") && <>
          {focused?.type !== "trip" && (view === "commissions" ?
            <CrmCommissionWorkspace items={tripItems} hasInsurance={id=>insuranceTrips.has(id)} tab={commissionView} onTab={setCommissionView}
              sort={commissionSort} onSort={setCommissionSort} query={commissionQuery} onQuery={setCommissionQuery} filters={<>{tripFilters}{financeFilters}</>}
              status={financeListStatus} onRetry={()=>void refreshFinance()}
              onOpen={setCommissionRequest} /> : <>
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><h2 className="text-lg font-semibold">Viagens</h2><p className="text-sm text-slate-500">Reservas, prazos e serviços por viagem.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => { setShowPdfImport(false); setPdfPreview(null); setPdfSource(null); setShowTripForm((open) => !open); }} className="rounded-full border border-orange-800 px-5 py-2.5 text-sm font-semibold text-orange-800 hover:bg-orange-50">{showTripForm ? "Fechar formulário" : "Nova viagem"}</button><button type="button" onClick={() => { setShowTripForm(false); setShowPdfImport((open) => !open); setPdfPreview(null); setPdfSource(null); }} className="rounded-full bg-orange-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-900">{showPdfImport ? "Fechar importação" : "Importar PDF"}</button></div></div>
          <div className="mb-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input type="search" aria-label="Pesquisar viagens" placeholder="Destino, cliente, operador ou referência" className={inputClass + " min-w-0 flex-1 basis-56 sm:max-w-md"} value={tripQuery} onChange={event=>setTripQuery(event.target.value)}/>
              <button type="button" className={archiveButton} aria-expanded={filtersExpanded} aria-controls="trip-list-filters" onClick={()=>setFiltersExpanded(open=>!open)}>
                Filtros{activeTripFilters > 0 ? ` (${activeTripFilters})` : ""}
              </button>
              <span className="text-sm text-slate-500">{visibleTrips.length} {visibleTrips.length===1 ? "viagem" : "viagens"}{showArchivedTrips ? (visibleTrips.length===1 ? " arquivada" : " arquivadas") : ""}</span>
            </div>
            <div id="trip-list-filters" hidden={!filtersExpanded}>
              <div className="space-y-3">{tripFilters}{financeFilters}</div>
            </div>
          </div>
          {showPdfImport && <section className="mb-6 rounded-2xl border border-orange-200 bg-orange-50/50 p-5 shadow-sm"><div className="mb-4"><h3 className="font-semibold">Importar reserva e serviços</h3><p className="mt-1 text-sm text-slate-600">Confirma os dados extraídos antes de guardar. Para documentos mistos, ativa o OCR integral (até 10 páginas).</p></div><form onSubmit={previewTripPdf} className="flex flex-wrap items-end gap-3"><label className="min-w-64 flex-1 space-y-1 text-sm font-semibold">Orçamento ou documento de reserva (PDF, JPG, PNG ou WebP até 15 MB)<input name="pdf_file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf" required className={`${inputClass} file:mr-3 file:rounded-full file:border-0 file:bg-orange-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold`} /></label><label><input type="checkbox" name="force_ocr"/> OCR integral</label><button disabled={pdfLoading} className="rounded-full bg-orange-800 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{pdfLoading ? "A ler documento…" : "Extrair campos"}</button></form>{pdfPreview && <form aria-label="Nova viagem" onSubmit={createManualTrip} className="mt-5 grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">{pdfPreview.warnings?.map(w=><p key={w} role="alert" className="sm:col-span-2 text-amber-900">{w}</p>)}<div className="sm:col-span-2"><p className="font-semibold text-orange-900">Campos sugeridos extraídos</p><p className="mt-1 text-sm text-slate-600">Revê e corrige tudo. Só depois de carregares em “Confirmar e criar viagem” será criado o registo e a checklist.</p></div><TripClientSelect clients={clients} id="crm-pdf-trip-clients" /><label className="space-y-1 text-sm font-semibold">Tipo de viagem<select name="travel_type" defaultValue={"general"} className={inputClass}>{Object.entries(travelTypeLabels).filter(([id])=>id!=="all").map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label className="space-y-1 text-sm font-semibold">Operador<input name="operator" maxLength={160} defaultValue={pdfPreview.operator} className={inputClass} /></label><label className="space-y-1 text-sm font-semibold">Referência da reserva (GBN ou outra)<input name="reference" maxLength={80} defaultValue={pdfPreview.reference} className={inputClass} /></label><h3 className="sm:col-span-2">2 · Viagem e datas</h3><label className="space-y-1 text-sm font-semibold">Destino<input name="destination" maxLength={240} defaultValue={pdfPreview.destination} className={inputClass} /></label><label className="space-y-1 text-sm font-semibold">Estado da viagem<select name="status" defaultValue="planning" className={inputClass}>{tripStatuses.map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}</select></label><label className="space-y-1 text-sm font-semibold">Partida<input name="departure_date" type="date" defaultValue={pdfPreview.departure_date} className={inputClass} /></label><label className="space-y-1 text-sm font-semibold">Regresso<input name="return_date" type="date" defaultValue={pdfPreview.return_date} className={inputClass} /></label><label className="space-y-1 text-sm font-semibold">Adultos<input name="adults" type="number" min={1} max={20} defaultValue={pdfPreview.adults} className={inputClass} /></label><label className="space-y-1 text-sm font-semibold">Crianças<input name="children_count" type="number" min={0} max={30} defaultValue={pdfPreview.children_count} className={inputClass} /></label><h3 className="sm:col-span-2">3 · Valor e notas</h3><label className="space-y-1 text-sm font-semibold">Valor total<input name="total_amount" type="number" min={0} max={9999999999.99} step="0.01" defaultValue={pdfPreview.total_amount} className={inputClass} /></label><label className="space-y-1 text-sm font-semibold">Moeda<input name="currency" required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" title="Código de moeda de 3 letras, por exemplo EUR" defaultValue={pdfPreview.currency || "EUR"} className={inputClass} /></label><div className="sm:col-span-2 rounded-xl border border-slate-200 p-4"><p className="font-semibold">Voos e hotéis sugeridos ({pdfPreview.services.length})</p>{pdfPreview.services.length === removedPdfServices.length && <p className="mt-1 text-sm text-slate-600">Sem voos ou alojamentos para importar. Podes adicioná-los na ficha da viagem.</p>}<div className="mt-3 space-y-3">{pdfPreview.services.map((service, index) => !removedPdfServices.includes(index) &&
              <CrmPdfServiceFields key={index} service={service} index={index}
                onRemove={() => setRemovedPdfServices(previous => [...previous, index])} />)}</div>{removedPdfServices.length > 0 && <button type="button" disabled={saving} className={archiveButton + " mt-3"} onClick={() => setRemovedPdfServices([])}>Repor serviços retirados</button>}</div><label className="space-y-1 text-sm font-semibold sm:col-span-2">Notas da viagem<textarea name="trip_notes" rows={3} maxLength={4000} defaultValue={pdfPreview.trip_notes} className={inputClass} placeholder="Outros dados úteis extraídos" /></label><div className="sm:col-span-2 flex justify-end"><button disabled={saving || clients.length === 0} className="rounded-full bg-orange-800 px-6 py-3 font-semibold text-white disabled:opacity-60">{saving ? "A guardar…" : "Confirmar e criar viagem"}</button></div></form>}</section>}
          {showTripForm && <form onSubmit={createManualTrip} className="mb-6 grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2">
            <h3 className="sm:col-span-2">1 · Cliente e reserva</h3><TripClientSelect clients={clients} /><label className="space-y-1 text-sm font-semibold">Tipo de viagem<select name="travel_type" defaultValue={"general"} className={inputClass}>{Object.entries(travelTypeLabels).filter(([id])=>id!=="all").map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
            <label className="space-y-1 text-sm font-semibold">Operador<input name="operator" maxLength={160} className={inputClass} /></label>
            <label className="text-sm">Referência da reserva (GBN ou outra)<input name="reference" maxLength={80} className={inputClass} placeholder="Opcional" /></label>
            <label className="text-sm">Outras referências de reserva<textarea name="extra_references" maxLength={1000} rows={2} className={inputClass} /></label>
            <label className="space-y-1 text-sm font-semibold">Destino<input name="destination" maxLength={240} className={inputClass} placeholder="Destino ou por definir" /></label>
            <label className="space-y-1 text-sm font-semibold">Partida<input name="departure_date" type="date" className={inputClass} /></label>
            <label className="space-y-1 text-sm font-semibold">Regresso<input name="return_date" type="date" className={inputClass} /></label>
            <label className="space-y-1 text-sm font-semibold">Estado<select name="status" defaultValue="planning" className={inputClass}>{tripStatuses.map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}</select></label>
            <label className="space-y-1 text-sm font-semibold">Adultos<input name="adults" type="number" min={1} max={20} className={inputClass} /></label>
            <label className="space-y-1 text-sm font-semibold">Crianças<input name="children_count" type="number" min={0} max={30} className={inputClass} /></label>
            <label className="space-y-1 text-sm font-semibold">Valor total<input name="total_amount" type="number" min={0} max={9999999999.99} step="0.01" className={inputClass} /></label>
            <label className="space-y-1 text-sm font-semibold">Moeda<input name="currency" required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" title="Código de moeda de 3 letras, por exemplo EUR" defaultValue="EUR" className={inputClass} /></label>
            <label className="space-y-1 text-sm font-semibold sm:col-span-2">Notas da viagem<textarea name="trip_notes" rows={3} maxLength={4000} className={inputClass} /></label>
            <div className="sm:col-span-2 flex justify-end"><button disabled={saving} className="rounded-full bg-orange-800 px-6 py-3 font-semibold text-white hover:bg-orange-900 disabled:opacity-60">{saving ? "A guardar…" : "Criar viagem e checklist"}</button></div>
          </form>}
          {clients.length === 0 && <p className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Cria primeiro um cliente na secção Clientes para poderes associar-lhe uma viagem.</p>}

          {financeListStatus==="loading" && <p role="status" className="mb-3 text-sm text-slate-600">A carregar valores financeiros…</p>}
          {financeListStatus==="error" && <div role="status" className="mb-3 text-sm text-slate-600">Dados financeiros indisponíveis. <button type="button" className="underline" onClick={()=>void refreshFinance()}>Tentar novamente</button></div>}
          {!showArchivedTrips && <div role="group" aria-label="Vista de viagens" className="mb-4 flex gap-2">
            {([["compact","Lista"],["list", "Lista detalhada"],["board", "Kanban"]] as const).map(([layout, label]) => <button key={layout} type="button"
              aria-pressed={tripLayout === layout} onClick={() => setTripLayout(layout)}
              className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${tripLayout === layout ? "border-orange-800 bg-orange-800 text-white" : "border-slate-300 bg-white text-slate-700"}`}>
              {label}
            </button>)}
            <button type="button" className={archiveButton} disabled={saving} onClick={() => {
              setSaving(true);
              void refreshAfterFinance().finally(() => setSaving(false));
            }}>Atualizar</button>
          </div>}
          {trips.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Ainda não há viagens. Podes converter um pedido ganho ou adicionar uma viagem a um cliente.</p> :
            tripLayout==="compact"?<CrmReservationIndex
              account={id=><FinanceTrip key={id} tripId={id} authorizedFetch={authorizedFetch} theme={theme}
                section="payments" onChanged={refreshAfterFinance} account={{
                  view:"summary",dialog:true,upload:null,files:null,
                  manage:target=>{openTrip(id,"payments");setTripItemFocus(target);}
                }}/>}
              items={tripItems} open={openTrip} shortcut={reservationShortcut} quick={openTripQuickAction} invoice={id=>{openTrip(id,"billing");setTripItemFocus("add-invoice-"+id);}}/> : boardVisible ? <CrmTripBoard items={tripBoardItems} stages={tripStatuses} busy={saving}
              onMove={(id, status) => void moveTrip(id, status)} onOpen={openTrip} onAlert={openTarget}
              onProposals={openTripProposals} onShortcut={reservationShortcut} onQuickAction={openTripQuickAction} /> : <CrmTripList mode="trips" onOpen={openTrip} onShortcut={reservationShortcut} onQuickAction={openTripQuickAction} items={tripItems} />}
          </>)}
          {focused?.type === "trip" && !trips.some(trip=>trip.id===focused.id) && <p role="status" className="text-sm text-slate-600">Não foi possível encontrar esta viagem. <button className="underline" type="button" onClick={()=>setFocused(null)}>Ver viagens</button></p>}
          {focused?.type === "trip" && trips.filter(trip=>trip.id===focused.id).map((trip) => <article id={"trip-"+trip.id} tabIndex={-1} key={trip.id} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <button type="button" className="mb-1 text-xs font-semibold text-orange-800 hover:underline" onClick={returnToTrips}>← {tripListView==="commissions"?"Voltar a Comissões":"Voltar a Viagens"}</button>
            <header className="mb-5 space-y-4">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-orange-800">{tripClientName(trip, clients, leads)}</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
                  <h3 className="mt-1 break-words text-xl font-bold">{trip.destination || "Destino por definir"}</h3>
                  <details key={trip.id + ":" + trip.destination} className="text-sm">
                    <summary className="cursor-pointer text-xs font-semibold text-orange-800 underline">Editar nome</summary>
                    <form className="my-2 flex flex-wrap items-end gap-2" onSubmit={event=>saveTripLabel(event, trip, "destination")}>
                      <label>Nome da viagem<input name="destination" defaultValue={trip.destination || ""} required pattern=".*\S.*" maxLength={240} className={inputClass} /></label>
                      <button type="submit" disabled={saving} className={archiveButton}>Guardar nome</button>
                    </form>
                  </details>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                  <span>{[trip.departure_date, trip.return_date].filter((d): d is string => Boolean(d)).map(dateLabel).join(" – ")||"Datas por definir"}</span>
                  <span>{tripStatuses.find(status => status.id === trip.status)?.label}</span>
                  {trip.operator&&<span>{trip.operator}</span>}
                  {trip.reference && <span className="inline-flex min-w-0 items-center gap-2"><strong className="break-all">{trip.reference}</strong><CopyClientField value={trip.reference} label="localizador" /></span>}
                </div>
                {flightLocatorSummary(trip.services) && <button type="button" onClick={() => showSection("flights")} className="mt-1 text-left text-xs font-semibold underline">PNR · {flightLocatorSummary(trip.services)}</button>}
                {trip.archived_at && <p className="text-sm text-slate-500">Arquivada</p>}
              </div>
              <div className={tripStyles.tools}>
                {!trip.archived_at && trip.status!=="cancelled" && financeByTrip.get(trip.id)?.total_amount!=null &&
                  <button type="button" className={tripTab==="billing"?archiveButton+" min-h-10":"min-h-10 rounded-xl bg-orange-800 px-3 py-2 text-sm font-semibold text-white"} onClick={()=>reservationShortcut(trip.id,"receipt")}>Registar pagamento</button>}
                {!trip.archived_at&&trip.status!=="cancelled"&&<>
                  <button type="button" className={tripTab==="billing"?"min-h-10 rounded-xl bg-orange-800 px-3 py-2 text-sm font-semibold text-white":archiveButton+" min-h-10"} onClick={()=>showSection("billing","add-invoice-"+trip.id)}>Adicionar fatura</button>
                  {financeListStatus==="ready"&&Number(financeByTrip.get(trip.id)?.customer_net)>0&&
                    <a className={archiveButton+" inline-flex min-h-10 items-center"} href={itineraryWorkspaceUrl({type:"trip",id:trip.id})}>Abrir roteiro</a>}
                </>}
                <button type="button" className={archiveButton+" min-h-10"} onClick={()=>reservationShortcut(trip.id,"ocr")}>Importar por OCR</button>
                <button type="button" className={archiveButton+" min-h-10"} onClick={()=>showSection("summary","trip-editor-"+trip.id)}>Editar reserva</button>
              <details className="text-sm">
                <summary className="min-h-10 cursor-pointer rounded-xl border border-slate-200 px-3 py-2 font-semibold">Mais ações</summary>
                <div className="mt-2 flex flex-wrap gap-2">
                  {trip.client_id && <button type="button" className={archiveButton} onClick={()=>openTarget({type:"client",id:trip.client_id!})}>Ficha do cliente</button>}
                  {trip.lead_id && <button type="button" className={archiveButton} onClick={()=>openTarget({type:"lead",id:trip.lead_id!})}>Pedido de origem</button>}
                  <button type="button" className={archiveButton} onClick={() => openTripProposals(trip.id)}>Propostas da viagem</button>
                  <button type="button" className={archiveButton} onClick={()=>newProposal({type:"trip",id:trip.id,label:trip.destination||"Viagem"})}>Nova proposta</button>
                  <button type="button" disabled={saving} className={archiveButton} onClick={() => void changeArchive(trip, "trips")}>{trip.archived_at ? "Restaurar viagem" : "Arquivar viagem"}</button>
                  <button type="button" disabled={saving} onClick={() => void deleteTrip(trip)}
                    className="rounded-full border border-red-200 px-4 py-2 text-xs font-semibold text-red-700 disabled:opacity-60">Apagar viagem</button>
                  {protectedDelete===trip.id&&<button type="button" disabled={saving} onClick={()=>void deleteTrip(trip,true)} className="rounded-full bg-red-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60">Apagar definitivamente</button>}
                </div>
              </details>
              </div>
            </header>
            {tripTab!=="summary"&&tripTab!=="billing"&&tripTab!=="commission"&&<div className="mb-5 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-4">
              {([{label:"Total a cobrar",value:financeByTrip.get(trip.id)?.payable_total,tab:"payments"},{label:"Já recebido",value:financeByTrip.get(trip.id)?.customer_net,tab:"payments"},{label:"Saldo do cliente",value:financeByTrip.get(trip.id)?.balance,tab:"payments"},{label:"Comissão da reserva",value:financeByTrip.get(trip.id)?.commission_confirmed??financeByTrip.get(trip.id)?.commission_expected,tab:"commission"}] as const).map(item=><button type="button" key={item.label} onClick={()=>showSection(item.tab)} className="min-w-0 break-words rounded-lg px-2 py-1.5 text-left hover:bg-white"><span className="block text-xs text-slate-500">{item.label} ↗</span><strong className="block text-sm tabular-nums sm:text-base">{formatMoney(item.value??null,trip.currency)}</strong></button>)}
            </div>}
            <div className={tripStyles.workspace}>
            <CrmTripTabs id={trip.id} active={tripTab} onChange={showSection} label={trip.reference||trip.destination||"Reserva"}
              counts={{
                travelers:new Set([trip.client_id,...(trip.client_ids||[])].filter(Boolean)).size,
                tasks:trip.tasks.filter(task=>!task.completed).length,
                flights:trip.services.filter(s=>s.service_type==="flight").length,
                hotels:trip.services.filter(s=>s.service_type==="accommodation").length,
                insurance:trip.services.filter(isAdditionalInsurance).length,
              }} />
            <div className={tripStyles.content}>
            <CrmTripPanel id={trip.id} tab={accountTab} active={tripTab}>
            <div hidden={tripTab!=="summary"}>
            {!trip.archived_at && trip.status !== "cancelled" &&
              <CrmTripAlerts onQuick={action=>openTripQuickAction(trip.id,action)} finance={financeByTrip.get(trip.id)} flowAction={flowStep(trip).label}
                returned={trip.status === "completed" || Boolean(trip.return_date && trip.return_date < today)}
                onFollowUp={() => showSection("posttrip")} onReview={() => showSection("communications",flowStep(trip).anchor)} active={tripTab === "summary"} tripId={trip.id} today={today} authorizedFetch={authorizedFetch}
                localAlerts={[...bookingAlerts(trip, today, tripClock), ...tripContextAlerts(trip, today, expiryAlertsForTrip(trip, clients, documents, today), followUpForTrip(trip, leads))]}/>}

            </div>
              <FinanceTrip authorizedFetch={authorizedFetch} tripId={trip.id}
                section={tripTab==="commission"?"commission":"payments"}
                scheduleFocus={tripTab==="payments"?tripPaymentFocus:undefined}
                receiptFocus={tripTab==="payments"?receiptRequest:null}
                onBackToReservation={tripTab==="payments"&&receiptRequest?.fromFlow?()=>showSection("communications","reservation-flow-"+trip.id):undefined}
                onOpenServices={()=>showSection("services")} theme={theme} onChanged={refreshAfterFinance}
                account={{
                  view:accountTab,
                  version:financeByTrip.get(trip.id)?.version,
                  reviewCommission:()=>setCommissionRequest({id:trip.id,mode:"review"}),
                  commissionSummary:<TripCommissionSummary finance={financeByTrip.get(trip.id)} open={setCommissionRequest} insurance={insuranceTrips.has(trip.id)}/>,
                  focus:tripTab==="payments"?tripItemFocus?.id:undefined,
                  manage:target=>showSection("payments",target),
                  upload:!trip.archived_at&&trip.status!=="cancelled"&&<details id={"add-invoice-"+trip.id} className={styles.uploadInvoice}><summary>Fatura em PDF · Fechar</summary>
                  <CrmDriveDocuments startInvoice authorizedFetch={authorizedFetch} tripId={trip.id} title={trip.reference||trip.destination||"Viagem"}
                    invoiceClients={clients.filter(c=>c.id===trip.client_id||trip.client_ids?.includes(c.id))}
                    onUploaded={()=>setInvoiceRevision(n=>n+1)} />
                </details>,
                  files:<CrmInvoices revision={invoiceRevision} key={trip.id+":invoices"} authorizedFetch={authorizedFetch} tripId={trip.id} active={tripTab==="billing"} onOpenDocuments={()=>showSection("documents")}/>,
                }}/>
            <div hidden={tripTab!=="summary"}>
            <TripProgress trip={trip} finance={financeByTrip.get(trip.id)} messages={flowMessages} open={showSection}/>
            {!trip.archived_at&&trip.status!=="cancelled"&&trip.status!=="completed"&&<CancellationReview key={trip.id} id={trip.id} currency={trip.currency}
              travelers={clients.filter(c=>c.id===trip.client_id||trip.client_ids?.includes(c.id))} services={trip.services}
              authorizedFetch={authorizedFetch} open={showSection}/>}
            <details className="mb-4"><summary className="cursor-pointer text-sm font-semibold">Ver detalhe da reserva</summary>
            <TripPrices gross={trip.gross_price ?? trip.total_amount} net={trip.net_price ?? null} currency={trip.currency}
              onCommission={() => showSection("commission")} />
            <dl className="mb-4 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div><dt className="text-slate-600">Datas</dt><dd>{[trip.departure_date, trip.return_date].filter((value): value is string => Boolean(value)).map(dateLabel).join(" – ") || "Por definir"}</dd></div>
              <div><dt className="text-slate-600">Operador</dt><dd>{trip.operator || "Por definir"}</dd></div>

              {financeByTrip.get(trip.id) && <div><dt className="text-slate-600">Saldo do cliente</dt><dd>{formatMoney(financeByTrip.get(trip.id)!.balance, trip.currency)}</dd></div>}
              <div><dt className="text-slate-600">Estado</dt><dd>{tripStatuses.find(status => status.id === trip.status)?.label}</dd></div>
              <div><dt className="text-slate-600">Total da reserva</dt><dd><button type="button" className="min-h-11 font-semibold underline"
                onClick={() => showSection("payments")}>{formatMoney(financeByTrip.get(trip.id)?.total_amount ?? trip.total_amount, trip.currency)}</button></dd></div>
              <TripInsurancePrices services={trip.services} reservation={financeByTrip.get(trip.id)?.total_amount ?? trip.total_amount}
                currency={trip.currency} onInsurance={() => showSection("insurance")} />
            </dl>
            </details>
            <details key={trip.id + ":" + trip.reference} open={!trip.reference} className="mb-4 rounded-xl border border-slate-200 p-4">
              <summary className="cursor-pointer font-semibold">{trip.reference ? "Referência da reserva · " + trip.reference + " · Editar" : "Adicionar referência da reserva (GBN)"}</summary>
              <form onSubmit={event => saveTripLabel(event, trip, "reference")} className="mt-3 flex flex-wrap items-end gap-3">
                <label className="min-w-0 flex-1 text-sm">Referência da reserva (GBN ou outra)
                  <input name="reference" required pattern=".*\S.*" maxLength={80} defaultValue={trip.reference || ""} placeholder="Ex. GBN-123456" className={inputClass} />
                </label>
                <button disabled={saving} className={archiveButton}>Guardar referência</button>
              </form>
            </details>
            <details id={"trip-editor-" + trip.id} className="mb-4 rounded-xl border border-slate-200 p-4">
              <summary className="mb-3 cursor-pointer font-semibold">Editar dados da viagem e viajantes</summary>
            <form key={`${trip.id}-${trip.reference}-${trip.extra_references}-${trip.status}-${trip.departure_date}-${trip.return_date}-${trip.destination}-${trip.operator}-${trip.travel_type}-${trip.adults}-${trip.children_count}-${trip.total_amount}-${trip.client_ids?.join(",")}`} onSubmit={(event) => saveTrip(event, trip)} className="mb-6 grid gap-3 sm:grid-cols-2">
              <TripClientSelect clients={clients} selectedIds={[...new Set([trip.client_id, ...trip.client_ids].filter((id): id is string => Boolean(id)))]} /><label className="space-y-1 text-sm font-semibold">Tipo de viagem<select name="travel_type" defaultValue={trip.travel_type||"general"} className={inputClass}>{Object.entries(travelTypeLabels).filter(([id])=>id!=="all").map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
              <label className="text-sm">Referência da reserva (GBN ou outra)<input name="reference" defaultValue={trip.reference || ""} maxLength={80} className={inputClass} /></label>
              <label className="text-sm">Outras referências de reserva<textarea name="extra_references" defaultValue={trip.extra_references || ""} maxLength={1000} rows={2} className={inputClass} /></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">Estado<select name="status" defaultValue={trip.status} className={inputClass}>{tripStatuses.map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}</select></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">Operador<input name="operator" defaultValue={trip.operator || ""} maxLength={160} className={inputClass} /></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">Destino<input name="destination" defaultValue={trip.destination || ""} maxLength={240} className={inputClass} /></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">Partida<input name="departure_date" type="date" defaultValue={trip.departure_date || ""} className={inputClass} /></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">Regresso<input name="return_date" type="date" defaultValue={trip.return_date || ""} className={inputClass} /></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">Adultos<input name="adults" type="number" min={1} max={20} defaultValue={trip.adults ?? ""} className={inputClass} /></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">Crianças<input name="children_count" type="number" min={0} max={30} defaultValue={trip.children_count ?? ""} className={inputClass} /></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">Valor total<input name="total_amount" type="number" min={0} max={9999999999.99} step="0.01" defaultValue={trip.total_amount ?? ""} className={inputClass} /></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">Moeda<input name="currency" required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" title="Código de moeda de 3 letras, por exemplo EUR" defaultValue={trip.currency || "EUR"} className={inputClass} /></label>
              <label className="space-y-1 text-xs font-semibold text-slate-600 sm:col-span-2">Notas da viagem<textarea name="trip_notes" rows={3} defaultValue={trip.trip_notes || ""} maxLength={4000} className={inputClass} /></label>
              <div className="sm:col-span-2"><button disabled={saving} className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Guardar viagem</button></div>
            </form>
            </details>
            </div>
            </CrmTripPanel>
            {(["summary","payments","billing","commission"] as const).filter(tab=>tab!==accountTab).map(tab=>
              <CrmTripPanel key={tab} id={trip.id} tab={tab} active={tripTab}>{null}</CrmTripPanel>
            )}
            <CrmTripPanel id={trip.id} tab="posttrip" active={tripTab}>
              <CrmPostTrip key={trip.id} authorizedFetch={authorizedFetch} tripId={trip.id} followup={
              trip.tasks.some(t=>t.title===contactTask)?<button type="button" className={archiveButton} onClick={()=>showSection("tasks")}>Ver tarefa de contacto</button>:
              <form onSubmit={event=>addTask(event,trip)}><input type="hidden" name="title" value={contactTask}/><input type="hidden" name="due_date" value={today}/><button disabled={saving} className={archiveButton}>Agendar contacto para hoje</button></form>
            }/>
            </CrmTripPanel>
            <CrmTripPanel id={trip.id} tab="travelers" active={tripTab}>
            <div className="mb-5 space-y-2">
              <h4 className="font-semibold">Documentação dos viajantes</h4>
              {clients.filter(client => (trip.client_ids || []).includes(client.id) || client.id === trip.client_id).map(client => {
                const clientDocuments = documents.filter(document=>document.client_id===client.id);
                return <div key={client.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                  <div><p className="font-medium">{client.full_name}</p>
                    {clientDocuments.length ? <ul className="text-sm text-slate-600">{clientDocuments.map(document=>
                      <li key={document.id} id={"crm-traveler-document-" + trip.id + "-" + document.id} tabIndex={-1}>{documentTypeLabels[document.document_type]} · validade {dateLabel(document.expires_on)}</li>)}</ul> :
                      <p className="text-sm text-slate-600">Sem documentos registados.</p>}
                  </div>
                  <button type="button" className={archiveButton} onClick={()=>openTarget({type:"client",id:client.id})}>Abrir ficha e OCR</button>
                </div>;
              })}
            </div>
            <button type="button" className={archiveButton + " min-h-11"} onClick={()=>showSection("summary","trip-editor-"+trip.id)}>Editar viajantes</button>
            </CrmTripPanel>
            <CrmTripPanel id={trip.id} tab="documents" active={tripTab}>
            {tripTab==="documents"&&<CrmTravelShareManager key={trip.id} tripId={trip.id} authorizedFetch={authorizedFetch}/>}
            {!trip.archived_at && trip.status !== "cancelled" && Number(financeByTrip.get(trip.id)?.customer_net) > 0 &&
              <div className="mb-3 rounded-xl bg-slate-50 p-4 text-sm">
                {trip.tasks.some(task => task.id === deliveryTaskId(trip.id) && task.completed) ? "Roteiro entregue ao cliente" :
                  <button type="button" className="min-h-11 font-semibold underline" onClick={()=>showSection("communications","trip-itinerary-"+trip.id)}>Roteiro por entregar · Abrir acompanhamento</button>}
              </div>}
            {sourceBooking?.trip===trip.id&&!trip.archived_at&&trip.status!=="cancelled"&&<section id="linked-booking-review" className="my-3">
              <button className={archiveButton} type="button" onClick={()=>setSourceBooking(null)}>Fechar leitura</button>
              <CrmExistingTripPdf key={sourceBooking.id} linked={sourceBooking} tripId={trip.id} tripDates={trip} authorizedFetch={authorizedFetch} onServicesImported={reloadTrips}/>
            </section>}
            <CrmDriveDocuments key={trip.id} revision={invoiceRevision}
              onReadService={trip.archived_at||trip.status==="cancelled"?undefined:file=>{
                setSourceBooking({trip:trip.id,id:file.drive_file_id,name:file.file_name});
                requestAnimationFrame(()=>document.getElementById("linked-booking-review")?.scrollIntoView({block:"start"}));
              }} authorizedFetch={authorizedFetch} tripId={trip.id} title={trip.reference || trip.destination || "Viagem"} includeProposalFiles
              invoiceClients={!trip.archived_at && trip.status !== "cancelled" ? clients.filter(client => client.id === trip.client_id || (trip.client_ids || []).includes(client.id)) : undefined}
              onOpenInvoiceEmail={()=>showSection("billing")} initialFile={pdfToArchive?.tripId === trip.id ? pdfToArchive.file : null} onUploaded={file => {setPdfToArchive(null);if(file.invoice_client_id)setInvoiceRevision(n=>n+1)}} />
            </CrmTripPanel>
            <CrmTripPanel id={trip.id} tab="history" active={tripTab}>
              {tripTab === "history" && <CrmActivity authorizedFetch={authorizedFetch}
                context={{ type: "trip", id: trip.id }} onOpen={openTarget} />}
            </CrmTripPanel>
            {(["accommodation", "flight"] as const).map(type => <CrmTripPanel key={type} id={trip.id}
              tab={type === "flight" ? "flights" : "hotels"} active={tripTab}>
              <div className="mb-4">
                <CrmExistingTripPdf key={trip.id} tripId={trip.id} tripDates={trip} authorizedFetch={authorizedFetch}
                  onServicesImported={reloadTrips} />
              </div>
              <CrmOperationalServices authorizedFetch={authorizedFetch} type={type} items={trip.services} tasks={trip.tasks} saving={saving} now={tripClock}
                onSave={(event, service) => void saveTripService(event, trip, service)}
                onDelete={service => void deleteTripService(trip, service)}
                onCheckin={(id, completed) => void toggleCheckin(trip, id, completed)}
                onConfirmHotel={trip.archived_at || ["completed", "cancelled"].includes(trip.status) ? undefined : service => void confirmHotel(trip, service)}
                finance={service => <CrmServiceFinanceEditor tripId={trip.id} service={service} authorizedFetch={authorizedFetch} onChanged={reloadTrips} />} />
            </CrmTripPanel>)}
            <CrmTripPanel id={trip.id} tab="communications" active={tripTab}
              pinned={<CrmPrecontractReplies key={trip.id} id={trip.id} authorizedFetch={authorizedFetch}
                auto={!trip.archived_at && trip.status !== "cancelled"}
                revision={flowMessages?.some(m => m.trip_id === trip.id && m.template_key === "precontract" && m.state === "sent")} />}>
            {!trip.archived_at && trip.status!=="cancelled" && <ReservationFlow id={trip.id}
              paid={financeListStatus==="ready" ? Number(financeByTrip.get(trip.id)?.customer_net)>0 : null}
              balance={financeListStatus === "ready" && Number(financeByTrip.get(trip.id)?.balance) > 0
                ? formatMoney(financeByTrip.get(trip.id)?.balance ?? null, trip.currency) : null}
              delivered={trip.tasks.some(t=>t.completed && t.id===deliveryTaskId(trip.id))}
              messages={flowMessages?.filter(m=>m.trip_id===trip.id) ?? null} authorizedFetch={authorizedFetch}
              onUpdated={async()=>{await Promise.all([loadFlow(),reloadTrips()]);}}
              onPayment={()=>{showSection("payments");if(financeListStatus==="ready")setReceiptRequest({fromFlow:true});}}
              onBilling={()=>showSection("billing")} onProposals={()=>openTripProposals(trip.id)}/>}
            <div className="mb-4 flex flex-wrap gap-2">
              <button type="button" className={archiveButton} onClick={()=>{setCalendarKind("");setCalendarDay(trip.departure_date || "");goToView("calendar");}}>Abrir calendário</button>
              {!trip.archived_at && trip.status!=="cancelled" && (() => {
                const finance=financeByTrip.get(trip.id);
                return finance && hasOpenCommission(finance) && <button type="button" className={archiveButton+" text-amber-800"}
                  onClick={()=>showSection("commission")}>Ver comissão por receber</button>;
              })()}
            </div>
            <CrmEmailPanel onSent={loadFlow} authorizedFetch={authorizedFetch} scope="trip" id={trip.id} recipientRevision={trip.client_ids?.join(",") ?? trip.client_id ?? ""} />
            </CrmTripPanel>
            <CrmTripPanel id={trip.id} tab="insurance" active={tripTab}>
              <CrmTripInsurance completed={trip.status==="completed"} key={trip.id} tripId={trip.id} services={trip.services.filter(isAdditionalInsurance)} title={trip.reference || trip.destination || "Viagem"} authorizedFetch={authorizedFetch} onChanged={refreshAfterFinance}/>
            </CrmTripPanel>
            <CrmTripPanel id={trip.id} tab="services" active={tripTab}>
            <CrmExistingTripPdf anchorId={"trip-ocr-"+trip.id} key={trip.id} tripId={trip.id} tripDates={trip} finance={financeByTrip.get(trip.id)} authorizedFetch={authorizedFetch}
              onServicesImported={reloadTrips} onTotalSaved={refreshAfterFinance} />
            <h4 className="mt-5 border-t border-slate-200 pt-5 text-sm font-semibold">Serviços e reservas</h4>
            <p className="mb-3 mt-2 text-sm text-slate-600">Quando o documento indica PVP ou NET e moeda, revê a sugestão em Valores e estado. Só os valores confirmados são guardados.</p>
            <CrmServiceFinanceSummary tripId={trip.id} currency={trip.currency} contracted={trip.total_amount} services={trip.services} authorizedFetch={authorizedFetch}/>
            {trip.services.length > 0 && <div className="mt-3 space-y-3">{trip.services.filter(service => !["flight", "accommodation"].includes(service.service_type) && !isAdditionalInsurance(service)).map((service) => <section key={service.id} tabIndex={-1} id={"crm-trip-service-"+service.id} className="space-y-2"><form onSubmit={(event) => saveTripService(event, trip, service)} className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2"><label className="space-y-1 text-xs font-semibold text-slate-600">Tipo<select name="service_type" defaultValue={service.service_type} className={inputClass}>{Object.entries(tripServiceTypeLabels).filter(([key]) => !["flight", "accommodation"].includes(key)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="space-y-1 text-xs font-semibold text-slate-600">Serviço<input name="title" required maxLength={240} defaultValue={service.title} className={inputClass} /></label><label className="space-y-1 text-xs font-semibold text-slate-600">Fornecedor<input name="provider" maxLength={160} defaultValue={service.provider || ""} className={inputClass} /></label><label className="space-y-1 text-xs font-semibold text-slate-600">Referência do serviço<input name="reference" maxLength={100} defaultValue={service.reference || ""} className={inputClass} /></label><label className="space-y-1 text-xs font-semibold text-slate-600">Início<input name="starts_on" type="date" defaultValue={service.starts_on || ""} className={inputClass} /></label><label className="space-y-1 text-xs font-semibold text-slate-600">Fim<input name="ends_on" type="date" defaultValue={service.ends_on || ""} className={inputClass} /></label><label className="space-y-1 text-xs font-semibold text-slate-600 sm:col-span-2">Detalhes<textarea name="details" rows={2} maxLength={4000} defaultValue={service.details || ""} className={inputClass} /></label><div className="sm:col-span-2 flex gap-2"><button disabled={saving} className="rounded-full bg-orange-800 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60">Guardar serviço</button><button type="button" disabled={saving} onClick={() => void deleteTripService(trip, service)} className="rounded-full border border-slate-300 px-4 py-2 text-xs text-slate-600">Remover</button></div></form>
              <CrmServiceFinanceEditor tripId={trip.id} service={service} authorizedFetch={authorizedFetch} onChanged={reloadTrips}/>
              </section>)}</div>}
            <form onSubmit={(event) => saveTripService(event, trip)} className="mt-3 grid gap-3 rounded-xl border border-dashed border-slate-300 p-4 sm:grid-cols-2"><label className="space-y-1 text-xs font-semibold text-slate-600">Tipo<select name="service_type" defaultValue="transfer" className={inputClass}>{Object.entries(tripServiceTypeLabels).filter(([key]) => !["flight", "accommodation"].includes(key)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="space-y-1 text-xs font-semibold text-slate-600">Serviço *<input name="title" required maxLength={240} className={inputClass} placeholder="Ex.: voo de ida" /></label><label className="space-y-1 text-xs font-semibold text-slate-600">Fornecedor<input name="provider" maxLength={160} className={inputClass} /></label><label className="space-y-1 text-xs font-semibold text-slate-600">Referência do serviço<input name="reference" maxLength={100} className={inputClass} /></label><label className="space-y-1 text-xs font-semibold text-slate-600">Início<input name="starts_on" type="date" className={inputClass} /></label><label className="space-y-1 text-xs font-semibold text-slate-600">Fim<input name="ends_on" type="date" className={inputClass} /></label><label className="space-y-1 text-xs font-semibold text-slate-600 sm:col-span-2">Detalhes<textarea name="details" rows={2} maxLength={4000} className={inputClass} /></label><div className="sm:col-span-2"><button disabled={saving} className="rounded-full border border-orange-800 px-4 py-2 text-xs font-semibold text-orange-800 disabled:opacity-60">Adicionar serviço</button></div></form>
            </CrmTripPanel>
            <CrmTripPanel id={trip.id} tab="tasks" active={tripTab}>
            <h4 className="border-t border-slate-200 pt-5 text-sm font-semibold">Checklist <span className="font-normal text-slate-500">({trip.tasks.filter((task) => task.completed).length}/{trip.tasks.length})</span></h4><p className="mt-1 text-xs text-slate-500">O CRM cria uma tarefa dois dias antes de cada voo com data definida. Recebes também um lembrete diário por email quando há check-ins por concluir, sem repetir o mesmo aviso.</p>
            <div className="mt-3 space-y-2">{[...trip.tasks].sort((a,b)=>Number(a.completed)-Number(b.completed)||(a.due_at||"9999").localeCompare(b.due_at||"9999")||a.sort_order-b.sort_order).map(task=><div key={task.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-3"><label className="flex min-w-0 flex-1 items-center gap-3"><input type="checkbox" checked={task.completed} disabled={saving} onChange={event=>void toggleCheckin(trip,task.id,event.currentTarget.checked)} className="size-5 shrink-0 accent-orange-800"/><span id={"task-title-"+task.id} tabIndex={-1} className={"break-words text-sm font-medium "+(task.completed?"line-through text-slate-500":"")}>{task.title}</span></label>
              <span className={"text-xs "+(!task.completed&&task.due_at&&lisbonDay(task.due_at)<today?"font-semibold text-red-700":"text-slate-500")}>{task.due_at?dateLabel(task.due_at):"Sem prazo"}</span></div>
              <details className="ml-8 mt-1 text-sm"><summary className="cursor-pointer text-xs underline">{task.source_service_id?"Detalhes do lembrete":"Editar tarefa"}</summary>
              <form key={task.id+"-"+task.title+"-"+task.due_at} onSubmit={event=>saveTask(event,trip,task)} className="mt-2 grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="completed" value={task.completed?"on":""}/><label className="text-xs">Tarefa<input name="title" defaultValue={task.title} maxLength={240} readOnly={Boolean(task.source_service_id)} className={inputClass}/></label>
                <label className="text-xs">Prazo<input name="due_date" type="date" defaultValue={task.due_at?localDateInput(task.due_at):""} readOnly={Boolean(task.source_service_id)} className={inputClass}/></label>
                <div className="flex flex-wrap gap-2 sm:col-span-2">{!task.source_service_id&&<button disabled={saving} className={archiveButton}>Guardar alterações</button>}{task.template_item_id&&task.template_override&&!task.completed&&<button type="button" disabled={saving} className={archiveButton} onClick={()=>void resetTemplateTask(task.id)}>Retomar automatismo</button>}{!task.source_service_id&&<button type="button" disabled={saving} className={archiveButton+" text-red-700"} onClick={()=>void deleteTask(trip,task)}>Remover</button>}</div>
              </form></details>
            </div>)}</div>
            <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold">Aplicar template de checklist</summary><CrmTripTemplatePicker authorizedFetch={authorizedFetch} tripId={trip.id} onChanged={reloadTrips}/></details>
            <form onSubmit={(event) => addTask(event, trip)} className="mt-4 grid gap-2 sm:grid-cols-[1fr_160px_auto]"><label className="sr-only" htmlFor={`new-task-${trip.id}`}>Nova tarefa</label><input id={`new-task-${trip.id}`} name="title" required maxLength={240} placeholder="Adicionar tarefa à checklist" className={inputClass} /><label className="sr-only" htmlFor={`new-task-date-${trip.id}`}>Prazo da nova tarefa</label><input id={`new-task-date-${trip.id}`} name="due_date" type="date" className={inputClass} /><button disabled={saving} className="rounded-full bg-orange-800 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-900 disabled:opacity-60">Adicionar</button></form>
            </CrmTripPanel>
            </div>
            </div>
          </article>)}
        </>}

        {!loading && view === "calendar" && <CrmCalendar key={calendarKind + ":" + calendarDay} initialKind={calendarKind} initialDay={calendarDay} authorizedFetch={authorizedFetch} clients={clients} onOpen={openTarget}/>}

      </section>

      {selected && <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}><aside role="dialog" aria-modal="true" aria-labelledby="lead-title" className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-2xl sm:p-8">
        <div className="flex items-start justify-between gap-4"><div><p className="text-sm text-slate-500">{selected.archived_at ? "Pedido arquivado" : "Pedido de viagem"}</p><h2 id="lead-title" tabIndex={-1} className="mt-1 text-2xl font-bold">{selected.full_name}</h2></div><button type="button" onClick={() => setSelected(null)} className="rounded-full border border-slate-300 px-3 py-1 text-sm" aria-label="Fechar detalhes">Fechar</button></div>
        {error && <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {leadActions(selected)}
        <section aria-label="Tratar deste pedido" className="mt-4 space-y-3 rounded-xl border border-orange-200 bg-orange-50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">{selected.destination || "Destino por definir"} · {leadStatuses.find(stage => stage.id === selected.status)?.label}</p>
              <p className="mt-1 text-sm text-slate-700">{selected.follow_up_date ? "Próximo contacto: " + dateLabel(selected.follow_up_date) : "Sem próximo contacto marcado"}</p>
              <p className="mt-1 text-sm text-slate-700">{[selected.departure_date && dateLabel(selected.departure_date), selected.return_date && dateLabel(selected.return_date)].filter(Boolean).join(" a ") || selected.travel_period || "Datas por definir"} · {selected.adults} adulto(s){selected.children_ages.length ? " · " + selected.children_ages.length + " criança(s)" : ""} · {selected.budget ? budgetLabels[selected.budget] || selected.budget : "Orçamento por definir"}</p>
            </div>
            {!selected.archived_at && (() => {
              const action = leadNextAction(selected);
              return action && <button type="button" className="min-h-11 rounded-xl bg-orange-800 px-4 text-sm font-semibold text-white" onClick={() => runLeadAction(selected, action)}>{action.label}</button>;
            })()}
          </div>
          {!leadLinks[selected.id] && <p className="text-sm text-slate-700">Não foi possível carregar as propostas deste pedido. Podes consultá-las em Propostas.</p>}
          {leadLinks[selected.id] && (() => {
            const { recent, active } = leadLinks[selected.id];
            const proposals = active && !recent.some(p => p.id === active.id) ? [active,...recent] : recent;
            return proposals.length > 0 && <div className="border-t border-orange-200 pt-2">
              <h3 className="text-xs font-semibold text-slate-700">Propostas deste pedido</h3>
              <ul className="mt-1 space-y-1">{proposals.map(proposal => <li key={proposal.id}>
                <button type="button" className="min-h-10 break-words text-left text-sm text-orange-900 underline" onClick={() => proposalFromRequest(selected, proposal.id)}>
                  {proposal.title} · {requestProposalStatus[proposal.status]} · v{proposal.current_version}
                </button>
              </li>)}</ul>
            </div>;
          })()}
          {trips.filter(item => item.lead_id === selected.id).map(item => <button key={item.id} type="button" className="block min-h-10 text-left text-sm text-orange-900 underline"
            onClick={() => openTrip(item.id)}>Abrir viagem · {item.reference || item.destination || "Viagem"}{item.archived_at ? " · Arquivada" : ""}</button>)}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={archiveButton} onClick={() => {
              const panel = document.getElementById("lead-email-panel");
              panel?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click();
              panel?.scrollIntoView({ block: "start" });
            }}>Ver emails</button>
            <button type="button" className={archiveButton} onClick={() => showHistory({ type: "lead", id: selected.id, label: selected.full_name })}>Histórico</button>
            {!selected.archived_at && leadLinks[selected.id]?.active && selected.status !== "lost" && selected.status !== "won" &&
              <button type="button" className={archiveButton} onClick={() => proposalFromRequest(selected)}>Nova proposta</button>}
            {!selected.archived_at && selected.status === "won" && !trips.some(item => item.lead_id === selected.id) &&
              <button type="button" className={archiveButton} disabled={saving} onClick={() => void convertLead(selected)}>Criar viagem e checklist</button>}
          </div>
        </section>
        <dl className="mt-6 grid grid-cols-2 gap-4 text-sm"><div className="col-span-2"><dt className="text-slate-500">Email</dt><dd>{selected.email ? <a className="font-medium text-orange-800 underline" href={`mailto:${selected.email}`}>{selected.email}</a> : "Por preencher"}</dd></div><div><dt className="text-slate-500">Origem</dt><dd className="font-medium">{isManualLeadSource(selected.source) ? manualLeadSources[selected.source] : selected.source === "public_form" ? "Formulário" : "Outro"}</dd></div>{selected.phone && <div><dt className="text-slate-500">Telefone</dt><dd><a className="font-medium" href={`tel:${selected.phone}`}>{selected.phone}</a></dd></div>}<div><dt className="text-slate-500">Idioma</dt><dd className="font-medium">{selected.language.toUpperCase()}</dd></div>{selected.destination && <div className="col-span-2"><dt className="text-slate-500">Destino</dt><dd className="font-medium">{selected.destination}</dd></div>}<div><dt className="text-slate-500">Partida</dt><dd className="font-medium">{selected.departure_date || "Por definir"}</dd></div><div><dt className="text-slate-500">Regresso</dt><dd className="font-medium">{selected.return_date || "Por definir"}</dd></div><div><dt className="text-slate-500">Flexibilidade nas datas</dt><dd className="font-medium">{selected.date_flexible ? "Sim" : "Não"}</dd></div>{selected.travel_period && <div><dt className="text-slate-500">Período aproximado</dt><dd className="font-medium">{selected.travel_period}</dd></div>}<div><dt className="text-slate-500">Viajantes</dt><dd className="font-medium">{selected.adults} adultos · {selected.children_ages.length} crianças{selected.children_ages.length ? ` (${selected.children_ages.join(", ")} anos)` : ""}</dd></div><div><dt className="text-slate-500">Orçamento / pessoa</dt><dd className="font-medium">{selected.budget ? budgetLabels[selected.budget] || selected.budget : "—"}</dd></div>{selected.travel_style && <div className="col-span-2"><dt className="text-slate-500">Estilo de viagem</dt><dd className="font-medium">{selected.travel_style}</dd></div>}{selected.notes && <div className="col-span-2"><dt className="text-slate-500">Mais detalhes</dt><dd className="whitespace-pre-wrap font-medium">{selected.notes}</dd></div>}</dl>
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-semibold">Outras ações</summary>
          <div className="mt-2 flex flex-wrap gap-2">
            {!selected.archived_at && !selected.client_id && <button type="button" className={archiveButton} disabled={saving} onClick={() => void createClientFromLead(selected)}>Criar cliente a partir do pedido</button>}
            {selected.client_id && <button type="button" className={archiveButton} onClick={() => openTarget({type:"client",id:selected.client_id!})}>Abrir ficha do cliente</button>}
          </div>
        </details>
        {isManualLeadSource(selected.source) && !selected.archived_at && <div className="mt-4">
          {editingLeadId === selected.id ? <CrmManualLeadForm<Lead> key={selected.id} clients={clients} existing={selected} authorizedFetch={authorizedFetch}
            onCancel={() => setEditingLeadId("")} onSaved={manualLeadSaved} /> :
            <button type="button" className={archiveButton} onClick={() => setEditingLeadId(selected.id)}>Editar dados do pedido</button>}
        </div>}
        <div id="lead-email-panel" className="mt-6"><CrmEmailPanel key={selected.id} authorizedFetch={authorizedFetch} scope="lead" id={selected.id} /></div>
        {!selected.archived_at && <>
        <form key={selected.id + ":" + (selected.follow_up_date ?? "")} onSubmit={saveLead} className="mt-8 space-y-5 border-t border-slate-200 pt-6"><label className="block space-y-2 text-sm font-semibold">Fase comercial<select name="status" defaultValue={selected.status} className={inputClass}>{leadStatuses.map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}</select></label><label className="block space-y-2 text-sm font-semibold">Próximo contacto<input name="follow_up_date" type="date" defaultValue={selected.follow_up_date || ""} className={inputClass} /><span className="text-xs font-normal text-slate-500">Aparece no Dashboard e no calendário.</span></label>{selected.status === "lost" && <label className="block space-y-2 text-sm font-semibold">Motivo de perda<textarea name="lost_reason" defaultValue={selected.lost_reason || ""} rows={2} maxLength={500} className={inputClass} /></label>}<label className="block space-y-2 text-sm font-semibold">Notas internas<textarea name="internal_notes" defaultValue={selected.internal_notes || ""} rows={5} maxLength={4000} className={inputClass} placeholder="Acompanhamento e próximos passos" /></label>{saved && <p role="status" className="text-sm text-orange-800">Alterações guardadas.</p>}<div className="flex flex-wrap gap-3"><button disabled={saving} className="rounded-full bg-orange-800 px-6 py-3 font-semibold text-white hover:bg-orange-900 disabled:opacity-60">{saving ? "A guardar…" : "Guardar alterações"}</button></div></form></>}
      </aside></div>}
    </main>
  );
}

function leadName(leadId: string | null, leads: Lead[]) {
  return leadId ? leads.find((lead) => lead.id === leadId)?.full_name || "Cliente" : "Cliente";
}

function expiryAlertsForTrip(trip: Trip, clients: Client[], documents: ClientDocument[], today: string): TripAlert[] {
  const travelers = new Set([trip.client_id, ...(trip.client_ids || [])]);
  const limit = trip.return_date && trip.return_date >= today && !trip.archived_at &&
    !["completed","cancelled"].includes(trip.status) ? passportReviewLimit(trip.return_date) : null;
  return documents.filter(doc => travelers.has(doc.client_id)).map(doc => {
    const name = clients.find(client => client.id === doc.client_id)?.full_name ?? "Viajante";
    const review = doc.document_type === "passport" && limit && doc.expires_on < limit;
    return { id: doc.id, date: doc.expires_on, kind: review ? "Passaporte" : "Documento",
      title: review ? name + " · expira em " + dateLabel(doc.expires_on) + " · validade até " + dateLabel(limit!) + " para cumprir a margem de 6 meses" : name + " · " + documentTypeLabels[doc.document_type],
      target: { type: "client", id: doc.client_id } };
  });
}

function followUpForTrip(trip: Trip, leads: Lead[]): TripAlert | null {
  const lead = activeLeadFollowups(leads).find(item => item.id === trip.lead_id);
  return lead?.follow_up_date ? { id: lead.id, date: lead.follow_up_date, kind: "Seguimento", title: lead.full_name,
    target: { type: "lead", id: lead.id } } : null;
}

function tripClientName(trip: Trip, clients: Client[], leads: Lead[]) {
  const ids = trip.client_ids?.length ? trip.client_ids : trip.client_id ? [trip.client_id] : [];
  const names = ids.map((id) => clients.find((client) => client.id === id)?.full_name).filter(Boolean);
  return names.length ? names.join(", ") : trip.lead_id ? leadName(trip.lead_id, leads) : "Cliente removido";
}




function TripProgress({trip,finance,messages,open}:{
  trip:Trip;finance?:FinanceSummary;messages:FlowEmail[]|null;open:(tab:TripTab,target?:string)=>void
}){
  const events=messages?.filter(m=>m.trip_id===trip.id);
  const state=(key:string)=>!events?"A verificar":events.some(m=>m.template_key===key&&m.state==="sent")?"Enviado":
    events.some(m=>m.template_key===key)?"Confirmar envio":"Por enviar";
  const steps:[string,string,TripTab,string?][]=[
    ["Pré-contratual",state("precontract"),"communications","trip-precontract-"+trip.id],
    ["Pós-contratual",state("booking"),"communications","trip-booking-"+trip.id],
    ["Roteiro",trip.tasks.some(t=>t.id===deliveryTaskId(trip.id)&&t.completed)?"Entregue":"Por entregar","communications","trip-itinerary-"+trip.id],
    ["Comissão",trip.status!=="completed"?"Previsão":!finance?"A verificar":finance.commission_has_discrepancy?"Rever diferença":hasOpenCommission(finance)?"Por receber":"Conferir","commission"],
  ];
  const services=[...trip.services].sort((a,b)=>(a.starts_on||"9999").localeCompare(b.starts_on||"9999")||
    (a.booking?.departure_time||"").localeCompare(b.booking?.departure_time||"")||a.sort_order-b.sort_order);
  return <section className="mb-4 space-y-3">
    {!trip.archived_at&&trip.status!=="cancelled"&&<div aria-label="Estado da viagem" className="grid grid-cols-2 gap-1 xl:grid-cols-4">
      {steps.map(([label,value,tab,anchor])=><button type="button" className="rounded-lg px-3 py-2 text-left hover:bg-slate-50" key={label} onClick={()=>open(tab,anchor)}>
        <span className="block text-xs text-slate-600">{label}</span><strong className="block text-sm">{value}</strong>
      </button>)}
    </div>}
    <div className="rounded-xl border border-slate-200 px-3">
      <div className="flex flex-wrap items-center justify-between gap-2 py-2">
        <h4 className="text-sm font-bold">Serviços por data · {services.length}</h4>
        <button type="button" className="min-h-9 text-sm font-semibold text-orange-800 hover:underline" onClick={()=>open("services","trip-ocr-"+trip.id)}>+ Importar documento</button>
      </div>
      {services.map(s=>{
        const tab=s.service_type==="flight"?"flights":s.service_type==="accommodation"?"hotels":isAdditionalInsurance(s)?"insurance":"services";
        const cancelled=s.booking?.status==="cancelled"||s.service_status==="cancelled";
        return <div key={s.id} className="flex items-start gap-2 border-t border-slate-200 py-2 text-sm">
          <div className="min-w-0 flex-1">
            <button type="button" className="grid w-full items-center gap-x-3 break-words text-left hover:text-orange-800 sm:grid-cols-[10rem_1fr_auto]" onClick={()=>open(tab,"crm-trip-service-"+s.id)}>
              <span className="tabular-nums text-slate-600">{s.starts_on?dateLabel(s.starts_on):"Sem data"} {s.booking?.departure_time}</span>
              <span><strong>{s.title}</strong> <span className="sm:hidden">↗ </span>{cancelled?"· Cancelado":s.booking?.status==="confirmed"?"· Confirmado":""}
              <span className="block text-xs text-slate-600">{[s.provider,s.reference,s.ends_on&&"Até "+dateLabel(s.ends_on)].filter(Boolean).join(" · ")}</span></span>
              <span className="hidden text-xs font-semibold text-orange-800 sm:block">Abrir ↗</span>
            </button>
            {s.details&&<details className="mt-1 text-xs text-slate-600 sm:ml-[10.75rem]"><summary className="cursor-pointer">Observações</summary>
              <p className="whitespace-pre-wrap break-words">{s.details}</p></details>}
          </div>

        </div>;
      })}
    </div>
  </section>;
}

function NasTools({authorizedFetch}:{authorizedFetch:import("@/lib/crm-office-types").AuthorizedFetch}){
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  return <details onToggle={event=>setOpen(event.currentTarget.open)} className="mt-2 text-sm">
    <summary className="cursor-pointer">Manutenção de ficheiros</summary>
    {open&&<><CrmNasMigration authorizedFetch={authorizedFetch}/>
    <button type="button" className={archiveButton} disabled={busy} onClick={async()=>{
      if(!window.confirm("Organizar os documentos existentes nas pastas do NAS?"))return;
      setBusy(true);setMessage("A verificar o NAS…");
      try{
        const {organizeExistingNasFiles}=await import("@/lib/crm-nas-client");
        const done=await organizeExistingNasFiles(authorizedFetch,new AbortController().signal,true);
        setMessage(done?"Organização concluída.":"Não foi possível confirmar a configuração do NAS.");
      }catch(e){setMessage(e instanceof Error?e.message:"Erro na organização.");}
      finally{setBusy(false);}
    }}>Organizar pastas do NAS</button>
    <p role="status">{message}</p></>}
  </details>;
}
