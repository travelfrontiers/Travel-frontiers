import type { Itinerary, Transport } from "./itinerary-word";

export const itineraryPhotoLimit = 16;

export type Stay = { nome: string; entrada: string; saida: string };

export function guideSections(itinerary: Itinerary, stays: Stay[], transitDates: string[]) {
    const groups: { base: string; from: string; to: string; days: string[] }[] = [];
    for (const day of itinerary.days) {
        const stay = day.date && stays.find(item => day.date >= item.entrada && day.date < item.saida);
        const base = stay
            ? itinerary.days.find(item => item.date > stay.entrada && item.date < stay.saida
                && item.base && !transitDates.includes(item.date))?.base || stay.nome
            : day.base;
        const group = groups.at(-1);
        if (group && group.base === base) {
            group.to = day.date;
            group.days.push(day.title);
        } else {
            groups.push({ base, from: day.date, to: day.date, days: [day.title] });
        }
    }
    const hotels = stays.map(stay => ({
        ...stay, nights: Math.round((Date.parse(stay.saida) - Date.parse(stay.entrada)) / 86_400_000),
    }));
    const transfers = itinerary.days.filter(day => day.transports?.length || (transitDates.includes(day.date) && day.logistics));
    return { groups, hotels, transfers };
}


export function transportDetails(segment: Transport) {
    return [
        segment.departure && "Partida: " + segment.departure,
        segment.arrival ? "Chegada: " + segment.arrival : "Chegada: a confirmar",
        segment.tips && "Dica: " + segment.tips,
    ].filter(Boolean).join("\n");
}

export function activityParts(activity: string) {
    const separator = activity.indexOf(" — ");
    return separator > 0 && separator < 110
        ? { name: activity.slice(0, separator), description: activity.slice(separator + 3) }
        : { name: activity, description: "" };
}

function shortStop(activity: string) {
    const { name, description } = activityParts(activity);
    const bare = name.replace(/^\s*(?:[01]?\d|2[0-3])[:h][0-5]\d(?:\s*[-–]\s*(?:[01]?\d|2[0-3])[:h][0-5]\d)?\s*\*?\s*/, "")
        .replace(/^[·,–: -]+/, "").trim();
    const namedStop = /^(?:indicativ[oa]|estimad[oa]|a confirmar)?$/i.test(bare) ? "" : bare;
    if (namedStop && namedStop.length <= 60) return namedStop;
    const candidate = (namedStop || description || name).split(/[:;.!?]/, 1)[0].trim();
    if (candidate.length <= 60) return candidate;
    return candidate.slice(0, 60).replace(/\s+\S*$/, "").trim() + "…";
}

export function editorialDay(day: Itinerary["days"][number], transitDates: string[]) {
    const isTransfer = transitDates.includes(day.date);
    const periods = [
        { label: "Manhã", items: day.morning },
        { label: "Tarde", items: day.afternoon },
        { label: "Noite", items: day.evening },
    ].filter(({ items }) => items.length);
    const highlights = isTransfer
        ? [...new Set((day.transports ?? []).map(segment => segment.route).filter(Boolean))].slice(0, 3)
        : [...new Set(periods.map(({ items }) => shortStop(items[0])).filter(Boolean))];
    return { isTransfer, periods, highlights: highlights.length ? highlights : [day.base || day.title].filter(Boolean) };
}
