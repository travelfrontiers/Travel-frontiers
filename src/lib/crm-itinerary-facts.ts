import { bookingStates, type BookingDetails } from "./crm-booking-details";

export type ItineraryFacts = {
    ritmo?: string; obrigatorios?: string; apoio?: string;
    partida: string; regresso: string; resumo: string; dias_transito: string[];
    alojamentos: { nome: string; entrada: string; saida: string }[];
};

export type ItineraryService = {
    title: string | null; service_type: string; provider: string | null;
    starts_on: string | null; ends_on: string | null; booking: BookingDetails | null;
};
type Trip = { destination: string | null; departure_date: string | null; return_date: string | null };

const serviceLabels: Record<string, string> = {
    flight: "Voo", accommodation: "Alojamento", activity: "Atividade", transfer: "Transfer", other: "Outro serviço",
};
const clean = (value: string | null | undefined, limit = 160) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
const date = (value: string | null) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
    const parsed = new Date(value + "T00:00:00Z");
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : "";
};
const fields = (...items: string[]) => items.filter(Boolean).join(" · ");

export function crmItineraryFacts(trip: Trip, services: ItineraryService[]): ItineraryFacts {
    const alojamentos: ItineraryFacts["alojamentos"] = [];
    const tripDestination = clean(trip.destination, 300);
    let resumo = tripDestination ? `Destinos registados no CRM: ${tripDestination}` : "Destinos por confirmar.";
    let included = 0, omitted = false;
    const transit = new Set<string>();
    const flights:string[]=[];
    const ordered = [...services].sort((a,b)=>
        (date(a.starts_on)||"9999").localeCompare(date(b.starts_on)||"9999") ||
        (a.booking?.departure_time||"").localeCompare(b.booking?.departure_time||""));
    for (const service of ordered) {
        const label = Object.hasOwn(serviceLabels, service.service_type) ? serviceLabels[service.service_type] : "";
        if (!label || service.booking?.status === "cancelled") continue;
        const booking = service.booking ?? {};
        const name = clean(service.title, 200);
        const start = date(service.starts_on), end = date(service.ends_on);
        if(service.service_type==="flight" || (service.service_type==="other" && /^(?:comboio|train|trem|rail|ferry|autocarro|bus)\b/i.test(name))){
            if(start)transit.add(start);
            if(end)transit.add(end);
        }
        const status = booking.status && Object.hasOwn(bookingStates, booking.status) ? bookingStates[booking.status] : bookingStates.pending;
        const provider = clean(service.provider);
        const common = fields(name, provider && provider !== name ? provider : "", `Estado: ${status}`);
        let detail = "";
        if (service.service_type === "flight") {
            flights.push(...[start,end].filter(Boolean));
            const origin = clean(booking.origin), destination = clean(booking.destination_airport ?? booking.destination);
            const route = origin && destination ? `${origin} → ${destination}` : fields(origin && "Origem: " + origin, destination && "Destino: " + destination);
            const departure = fields(start, clean(booking.departure_time, 16), clean(booking.departure_zone, 80));
            const arrival = fields(end, clean(booking.arrival_time, 16), clean(booking.arrival_zone, 80));
            detail = fields(clean(booking.flight_number, 20) && "N.º voo: " + clean(booking.flight_number, 20), route,
                departure && "Partida local: " + departure, arrival && "Chegada local: " + arrival);
        } else if (service.service_type === "accommodation") {
            const stayDays = start && end ? (Date.parse(end) - Date.parse(start)) / 86_400_000 : -1;
            if (name && stayDays >= 0 && stayDays < 24 && alojamentos.length < 24) {
                const shownName = status === bookingStates.confirmed ? name : clean(name, 183) + " (por confirmar)";
                alojamentos.push({ nome: shownName, entrada: start, saida: end });
            }
            detail = fields(clean(booking.city ?? booking.destination), start && "Entrada: " + start, end && "Saída: " + end,
                clean(booking.board, 100));
        } else {
            detail = fields(start && "Início: " + start, end && "Fim: " + end);
        }
        const line = "\n" + label + ": " + fields(common, detail);
        if (resumo.length + line.length > 4900) { omitted = true; continue; }
        resumo += line;
        included++;
    }
    if (!included) resumo += "\nNão há serviços de viagem registados; confirma os detalhes antes de gerar.";
    if (omitted) resumo += "\nHá mais serviços no CRM. Revê e acrescenta os relevantes antes de gerar.";
    const travel=[date(trip.departure_date),date(trip.return_date),...flights].filter(Boolean).sort();
    return { partida: travel[0]??"", regresso: travel.at(-1)??"", resumo, dias_transito: [...transit].sort().slice(0,24), alojamentos };
}
