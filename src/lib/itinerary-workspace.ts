export type ItineraryTarget = { type: "trip" | "document"; id: string };

export function itineraryTarget(search: string): ItineraryTarget | null {
    const params = new URLSearchParams(search);
    const trip = params.get("viagem");
    const document = params.get("documento");
    if (trip && !document && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(trip)) {
        return { type: "trip", id: trip.toLowerCase() };
    }
    if (document && !trip && /^[a-zA-Z0-9_-]{1,128}$/.test(document)) {
        return { type: "document", id: document };
    }
    return null;
}

export function itineraryWorkspaceUrl(target: ItineraryTarget) {
    return "/admin/roteiros?" + new URLSearchParams({
        [target.type === "trip" ? "viagem" : "documento"]: target.id,
    });
}

/** A standalone itinerary lives only in the private Sanity drafts namespace. */
export function prepareStandaloneItinerary(id: string, value: string, preferences: string) {
    const title = value.trim(), notes = preferences.trim();
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)) throw new TypeError("Identificador de roteiro inválido.");
    if (!title || title.length > 150) throw new TypeError("Indica um título com até 150 caracteres.");
    if (notes.length > 2000) throw new TypeError("As preferências não podem exceder 2000 caracteres.");
    return {_id:"drafts."+id,_type:"roteiro" as const,title,...(notes?{notes}:{})};
}

export function standaloneDocuments(entries: {_id:string;title?:string;_updatedAt?:string}[]) {
    const docs = new Map<string,{id:string;title:string;draft:boolean}>();
    for (const entry of entries) {
        const draft = entry._id.startsWith("drafts.");
        const id = draft ? entry._id.slice(7) : entry._id;
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) continue;
        const before = docs.get(id);
        if (!before || (!before.draft && draft)) docs.set(id,{id,title:entry.title?.trim() || "Roteiro sem título",draft});
    }
    return [...docs.values()].slice(0,12);
}
