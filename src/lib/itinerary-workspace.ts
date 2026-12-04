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
