"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { lisbonDay } from "@/lib/lisbon-day";
import type { Locale } from "@/i18n/dictionaries";

const inputClass = "w-full rounded-xl border border-slate-300 public-dark:border-slate-600 bg-white public-dark:bg-[#101622] px-4 py-3 text-slate-900 public-dark:text-slate-100 outline-none transition focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20";
const budgetIds = ["under_500", "500_1000", "1000_1500", "1500_2000", "over_2000", "undecided"] as const;

function nextDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(year, month - 1, day + 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
}

const copy = {
  pt: {
    fullName: "Nome completo", email: "Email", emailInvalid: "Introduz um endereço de email válido.", dateOrder: "A data de regresso tem de ser posterior à data de partida.", phone: "Telefone", destination: "Destino ou ideia de viagem", destinationHint: "Ex.: Japão, praia com crianças ou estou aberto a sugestões",
    departure: "Data de partida", returning: "Data de regresso", flexible: "Tenho flexibilidade nas datas", dateRule: "Indica as datas de partida e regresso ou, se forem flexíveis, o período aproximado.", travelers: "Quantas pessoas vão viajar? *", adults: "Adultos *", children: "Crianças", selectAge: "Seleciona a idade", adult: "adulto", adultsPlural: "adultos", year: "ano", years: "anos",
    budgetTitle: "Qual é o orçamento aproximado por pessoa? *", budgetHint: "Considera o valor aproximado que tens disponível por pessoa para a viagem.",
    budgets: ["Até 500 €", "500 € – 1.000 €", "1.000 € – 1.500 €", "1.500 € – 2.000 €", "Mais de 2.000 €", "Ainda não defini"],
    style: "Estilo de viagem", styleHint: "Praia, circuito, cidade…", details: "Mais detalhes", detailsHint: "Partilha todas as preferências ou requisitos importantes para a tua viagem",
    privacy: "Li a", privacyLink: "informação de privacidade", privacySummary: "Tiago Ferreira (Travel Frontiers) usa os teus dados para preparar o orçamento. O pedido fica no CRM e é enviado por email. O Telegram recebe um resumo com nome, destino, datas, número de viajantes e orçamento. Sem reserva, o prazo normal para os detalhes é de seis meses após a última atividade. Podes pedir a eliminação da ficha de contacto mantida em separado. Evita incluir dados de saúde, documentos ou dados bancários.", send: "Enviar pedido", sending: "A enviar…", sent: "Pedido enviado com sucesso! Vou analisar as informações e responder-te por email nas próximas 24 horas.", failed: "Não foi possível enviar o pedido. Tenta novamente mais tarde.", rateLimited: "Recebemos vários pedidos desta ligação. Aguarda uma hora antes de tentar novamente ou contacta-me por email.", invalid: "Revê os campos obrigatórios e tenta novamente.", invalidContact: "Confirma o nome e o formato do email.", invalidDestination: "Indica o destino ou uma ideia de viagem.", invalidTravelers: "Confirma o número de adultos e seleciona a idade de cada criança.", invalidBudget: "Seleciona um orçamento aproximado.", invalidPrivacy: "Confirma que leste a informação de privacidade.", period: "Período aproximado", periodHint: "Por exemplo, segunda quinzena de abril", invalidDates: "Confirma as datas ou indica um período aproximado.",
  },
  en: {
    fullName: "Full name", email: "Email", emailInvalid: "Enter a valid email address.", dateOrder: "The return date must be after the departure date.", phone: "Phone", destination: "Destination or trip idea", destinationHint: "E.g. Japan, a beach trip with children, or I’m open to suggestions",
    departure: "Departure date", returning: "Return date", flexible: "My dates are flexible", dateRule: "Enter your departure and return dates or, if flexible, an approximate travel period.", travelers: "How many people are travelling? *", adults: "Adults *", children: "Children", selectAge: "Select age", adult: "adult", adultsPlural: "adults", year: "year", years: "years",
    budgetTitle: "What is your approximate budget per person? *", budgetHint: "Consider the approximate amount you have available per person for this trip.",
    budgets: ["Up to €500", "€500 – €1,000", "€1,000 – €1,500", "€1,500 – €2,000", "Over €2,000", "I haven’t decided yet"],
    style: "Travel style", styleHint: "Beach, touring, city break…", details: "More details", detailsHint: "Share any preferences or important requirements for your trip",
    privacy: "I have read the", privacyLink: "privacy information", privacySummary: "Tiago Ferreira (Travel Frontiers) uses your details to prepare your quote. Your request is stored in the CRM and sent by email. A Telegram alert includes your name, destination, dates, party size and budget. Without a booking, enquiry details are normally kept for six months from last activity. You may ask to delete the separate contact record. Please leave out medical, identity document and banking details.", send: "Send request", sending: "Sending…", sent: "Request sent successfully! I’ll review your details and reply by email within the next 24 hours.", failed: "We couldn’t send your request. Please try again later.", rateLimited: "We have received several requests from this connection. Please wait an hour before trying again or contact me by email.", invalid: "Please review the required fields and try again.", invalidContact: "Check your name and email format.", invalidDestination: "Enter a destination or trip idea.", invalidTravelers: "Check the number of adults and select an age for each child.", invalidBudget: "Select an approximate budget.", invalidPrivacy: "Please confirm you have read the privacy information.", period: "Approximate travel period", periodHint: "For example, the second half of April", invalidDates: "Check your dates or enter an approximate travel period.",
  },
  fr: {
    fullName: "Nom complet", email: "E-mail", emailInvalid: "Saisissez une adresse e-mail valide.", dateOrder: "La date de retour doit être postérieure à la date de départ.", phone: "Téléphone", destination: "Destination ou idée de voyage", destinationHint: "Ex. : Japon, séjour balnéaire avec enfants ou ouvert(e) aux suggestions",
    departure: "Date de départ", returning: "Date de retour", flexible: "Mes dates sont flexibles", dateRule: "Indiquez vos dates de départ et de retour ou, si elles sont flexibles, une période approximative.", travelers: "Combien de personnes voyagent ? *", adults: "Adultes *", children: "Enfants", selectAge: "Sélectionnez l’âge", adult: "adulte", adultsPlural: "adultes", year: "an", years: "ans",
    budgetTitle: "Quel est le budget approximatif par personne ? *", budgetHint: "Indiquez le montant approximatif disponible par personne pour le voyage.",
    budgets: ["Jusqu’à 500 €", "500 € – 1 000 €", "1 000 € – 1 500 €", "1 500 € – 2 000 €", "Plus de 2 000 €", "Je n’ai pas encore décidé"],
    style: "Style de voyage", styleHint: "Plage, circuit, ville…", details: "Plus de détails", detailsHint: "Partagez vos préférences ou toute exigence importante pour votre voyage",
    privacy: "J’ai lu les", privacyLink: "informations de confidentialité", privacySummary: "Tiago Ferreira (Travel Frontiers) utilise vos données pour préparer votre devis. La demande est enregistrée dans le CRM et transmise par e-mail. Une alerte Telegram indique votre nom, la destination, les dates, le nombre de voyageurs et le budget. Sans réservation, les détails sont normalement conservés six mois après la dernière activité. Vous pouvez demander la suppression de la fiche de contact distincte. Évitez les données médicales, les pièces d’identité et les coordonnées bancaires.", send: "Envoyer la demande", sending: "Envoi…", sent: "Demande envoyée avec succès ! Je vais examiner les informations et vous répondre par e-mail dans les prochaines 24 heures.", failed: "Impossible d’envoyer la demande. Veuillez réessayer plus tard.", rateLimited: "Nous avons reçu plusieurs demandes depuis cette connexion. Veuillez attendre une heure avant de réessayer ou me contacter par e-mail.", invalid: "Vérifiez les champs obligatoires et réessayez.", invalidContact: "Vérifiez votre nom et le format de l’adresse e-mail.", invalidDestination: "Indiquez une destination ou une idée de voyage.", invalidTravelers: "Vérifiez le nombre d’adultes et sélectionnez l’âge de chaque enfant.", invalidBudget: "Sélectionnez un budget approximatif.", invalidPrivacy: "Veuillez confirmer avoir lu les informations de confidentialité.", period: "Période approximative", periodHint: "Par exemple, la deuxième moitié d’avril", invalidDates: "Vérifiez les dates ou indiquez une période approximative.",
  },
} satisfies Record<Locale, { [key: string]: string | string[] }>;

type Props = { lang: Locale; initialDestination?: string; today?: string };

export default function TripRequestForm({ lang, initialDestination = "", today = lisbonDay() }: Props) {
  const t = copy[lang];
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const confirmationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!message) return;
    confirmationRef.current?.focus({ preventScroll: true });
    confirmationRef.current?.scrollIntoView({ block: "center" });
  }, [message, success]);
  const [minimum, setMinimum] = useState(today);
  const refreshMinimum = () => setMinimum(lisbonDay());
  const [childrenCount, setChildrenCount] = useState(0);
  const [dateFlexible, setDateFlexible] = useState(false);
  const [email, setEmail] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [departureDate, setDepartureDate] = useState("");
  const [returnDate, setReturnDate] = useState("");
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  const periodRequired = dateFlexible && (!departureDate || !returnDate);
  const returnDateInvalid = Boolean(departureDate && returnDate && returnDate <= departureDate);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const currentDay = lisbonDay();
    setMinimum(currentDay);
    if ((departureDate && departureDate < currentDay) || (returnDate && returnDate <= currentDay)) {
      setSuccess(false);
      setMessage(t.invalidDates);
      return;
    }
    setBusy(true);
    setMessage("");
    setSuccess(false);
    const form = event.currentTarget;
    const data = new FormData(form);
    const rawChildrenAges = Array.from({ length: childrenCount }, (_, index) => data.get(`child_age_${index + 1}`));
    if (rawChildrenAges.some((age) => age === null || age === "")) {
      setBusy(false);
      setMessage(t.invalidTravelers);
      return;
    }
    const childrenAges = rawChildrenAges.map(Number);
    const payload = {
      language: lang,
      full_name: data.get("full_name"), email: data.get("email"), phone: data.get("phone"),
      destination: data.get("destination"), departure_date: data.get("departure_date"),
      return_date: data.get("return_date"), date_flexible: dateFlexible, travel_period: data.get("travel_period"),
      adults: Number(data.get("adults")), children_count: childrenCount, children_ages: childrenAges,
      travel_style: data.get("travel_style"), budget: data.get("budget"), notes: data.get("notes"),
      consent_privacy: data.get("consent_privacy") === "on", website: data.get("website"),
    };

    try {
      const response = await fetch("/api/trip-requests", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const fieldMessages: Record<string, string> = {
          contact: t.invalidContact, destination: t.invalidDestination, travelers: t.invalidTravelers,
          budget: t.invalidBudget, privacy: t.invalidPrivacy, dates: t.invalidDates,
        };
        setMessage(response.status === 429 || result?.error === "rate_limited" ? t.rateLimited
          : result?.error === "invalid_request" ? fieldMessages[result.field] || t.invalid : t.failed);
        return;
      }
      if (result?.ok !== true) {
        setMessage(t.failed);
        return;
      }
      form.reset();
      setChildrenCount(0);
      setDateFlexible(false);
      setEmail("");
      setEmailTouched(false);
      setDepartureDate("");
      setReturnDate("");
      setMessage(t.sent);
      setSuccess(true);
    } catch {
      setMessage(t.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-7">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.fullName} *<input className={inputClass} name="full_name" autoComplete="name" required minLength={2} maxLength={160} /></label>
        <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.email} *<input className={`${inputClass} ${emailTouched && email.length > 0 && !emailValid ? "border-red-600 focus:border-red-600 focus:ring-red-600/20" : ""}`} name="email" type="email" inputMode="email" autoComplete="email" required maxLength={254} pattern="[^\s@]+@[^\s@]+\.[^\s@]{2,}" value={email} aria-invalid={emailTouched && email.length > 0 && !emailValid} onChange={(event) => setEmail(event.target.value)} onBlur={() => setEmailTouched(true)} /></label>
        {emailTouched && email.length > 0 && !emailValid && <p role="alert" className="-mt-4 text-sm text-red-700 public-dark:text-red-300">{t.emailInvalid}</p>}
        <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.phone}<input className={inputClass} name="phone" type="tel" autoComplete="tel" maxLength={40} /></label>
        <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.destination} *<input className={inputClass} name="destination" defaultValue={initialDestination} maxLength={240} placeholder={t.destinationHint} required /></label>
        <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.departure}{dateFlexible ? "" : " *"}<input className={inputClass} name="departure_date" type="date" min={minimum} onFocus={refreshMinimum} value={departureDate} onChange={(event) => setDepartureDate(event.target.value)} required={!dateFlexible} /></label>
        <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.returning}{dateFlexible ? "" : " *"}<input className={inputClass} name="return_date" type="date" value={returnDate} onFocus={refreshMinimum} min={nextDate(departureDate > minimum ? departureDate : minimum)} onChange={(event) => setReturnDate(event.target.value)} required={!dateFlexible} /></label>
      </div>
      <div className="space-y-2">
        <label className="flex items-center gap-3 text-sm text-slate-700 public-dark:text-slate-200"><input name="date_flexible" type="checkbox" checked={dateFlexible} onChange={(event) => setDateFlexible(event.target.checked)} className="size-4 accent-teal-800" />{t.flexible}</label>
        <p className="text-sm text-slate-500 public-dark:text-slate-300">{t.dateRule}</p>
        {dateFlexible && <label className="block space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">
          {t.period}{periodRequired ? " *" : ""}
          <input className={inputClass} name="travel_period" placeholder={t.periodHint} minLength={3} maxLength={120} required={periodRequired} />
        </label>}
        {returnDateInvalid && <p role="alert" className="text-sm text-red-700 public-dark:text-red-300">{t.dateOrder}</p>}
      </div>

      <fieldset className="space-y-3">
        <legend className="text-base font-semibold text-slate-900 public-dark:text-slate-100">{t.travelers}</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.adults}
            <select className={inputClass} name="adults" required defaultValue="2">
              {Array.from({ length: 20 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count} {count === 1 ? t.adult : t.adultsPlural}</option>)}
            </select>
          </label>
          <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.children}
            <select className={inputClass} value={childrenCount} onChange={(event) => setChildrenCount(Number(event.target.value))}>
              {Array.from({ length: 13 }, (_, count) => <option key={count} value={count}>{count}</option>)}
            </select>
          </label>
        </div>
        {childrenCount > 0 && <div className="grid gap-5 sm:grid-cols-2">
          {Array.from({ length: childrenCount }, (_, index) => <label key={index} className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{lang === "pt" ? `Idade da criança ${index + 1}` : lang === "en" ? `Child ${index + 1} age` : `Âge de l’enfant ${index + 1}`} *
            <select className={inputClass} name={`child_age_${index + 1}`} required defaultValue="">
              <option value="" disabled>{t.selectAge}</option>
              {Array.from({ length: 18 }, (_, age) => <option key={age} value={age}>{age} {age === 1 ? t.year : t.years}</option>)}
            </select>
          </label>)}
        </div>}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-base font-semibold text-slate-900 public-dark:text-slate-100">{t.budgetTitle}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {budgetIds.map((id, index) => <label key={id} className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-slate-300 public-dark:border-slate-600 px-4 py-3 text-sm text-slate-800 public-dark:text-slate-100 transition hover:border-teal-700 has-[:checked]:border-teal-700 has-[:checked]:bg-teal-50 public-dark:has-[:checked]:bg-teal-950">
            <input className="size-4 accent-teal-800" type="radio" name="budget" value={id} required />
            <span>{t.budgets[index]}</span>
          </label>)}
        </div>
        <p className="text-sm text-slate-500 public-dark:text-slate-300">{t.budgetHint}</p>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.style}<input className={inputClass} name="travel_style" maxLength={120} placeholder={t.styleHint} /></label>
        <label className="space-y-2 text-sm font-medium text-slate-800 public-dark:text-slate-100">{t.details}<textarea className={inputClass} name="notes" rows={4} maxLength={4000} placeholder={t.detailsHint} /></label>
      </div>
      <label className="hidden" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      <p className="text-sm leading-6 text-slate-700 public-dark:text-slate-200">{t.privacySummary}</p>
      <label className="flex items-start gap-3 text-sm leading-6 text-slate-700 public-dark:text-slate-200"><input name="consent_privacy" type="checkbox" required className="mt-1 size-4 accent-teal-800" /><span>{t.privacy} <a href={`https://www.travelfrontiers.pt/privacy.html?lang=${lang}`} target="_blank" rel="noreferrer" className="underline">{t.privacyLink}</a>. *</span></label>
      {message && <div ref={confirmationRef} id="trip-request-confirmation" role={success ? "status" : "alert"} tabIndex={-1} className={`rounded-xl border p-4 text-sm font-medium outline-none ${success ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>{message}</div>}
      <button className="rounded-full bg-teal-800 px-7 py-3 font-semibold text-white transition hover:bg-teal-900 disabled:cursor-wait disabled:opacity-60" type="submit" disabled={busy}>{busy ? t.sending : t.send}</button>
    </form>
  );
}
