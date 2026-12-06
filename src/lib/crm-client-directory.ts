export const CLIENT_PAGE_SIZE = 25;

type DirectoryTrip = {
  status: string;
  archived_at: string | null;
  departure_date: string | null;
  return_date: string | null;
};

export function normalizeClientSearch(value: string) {
  return value.toLocaleLowerCase("pt-PT").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function matchesClientSearch(
  query: string,
  fields: readonly (string | null | undefined)[],
  phone: string | null,
  references: readonly (string | null | undefined)[],
) {
  const terms = normalizeClientSearch(query);
  if (!terms) return true;
  const haystack = normalizeClientSearch([...fields, phone, ...references].filter(Boolean).join(" "));
  if (terms.split(" ").every(term => haystack.includes(term))) return true;
  const digits = query.replace(/\D/g, "");
  if (digits && /^\+?[\d\s().-]+$/.test(query.trim()) && (phone ?? "").replace(/\D/g, "").includes(digits)) return true;
  const compact = terms.replace(/\s/g, "");
  return compact.length >= 3 && references.some(value =>
    (value ?? "").split(/[,;\n]+/).some(reference => normalizeClientSearch(reference).replace(/\s/g, "").includes(compact)));
}

export function clientPage<T>(items: readonly T[], requested: number) {
  const count = Math.max(1, Math.ceil(items.length / CLIENT_PAGE_SIZE));
  const page = Math.max(1, Math.min(count, requested));
  const start = (page - 1) * CLIENT_PAGE_SIZE;
  const end = Math.min(start + CLIENT_PAGE_SIZE, items.length);
  return { page, count, start, end, items: items.slice(start, end) };
}

export function isBookedClientTrip(trip: DirectoryTrip, today: string) {
  return !trip.archived_at && (trip.status === "confirmed" || trip.status === "travelling") &&
    (!trip.return_date || trip.return_date >= today) &&
    (trip.status === "travelling" || Boolean(trip.return_date) || !trip.departure_date || trip.departure_date >= today);
}

export function activeClientTravel<T extends DirectoryTrip>(trips: readonly T[], today: string) {
  return trips.filter(trip => isBookedClientTrip(trip, today)).sort((a, b) => {
    const rank = (trip: T) => trip.status === "travelling" ||
      (trip.departure_date && trip.departure_date < today && trip.return_date && trip.return_date >= today) ? 0 : 1;
    return rank(a) - rank(b) ||
      (a.departure_date || "9999-12-31").localeCompare(b.departure_date || "9999-12-31");
  });
}

export function latestDocumentExpiries<T extends { document_type: string; expires_on: string }>(documents: readonly T[]) {
  const latest = new Map<string, T>();
  for (const document of documents) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(document.expires_on)) continue;
    const previous = latest.get(document.document_type);
    if (!previous || previous.expires_on < document.expires_on) latest.set(document.document_type, document);
  }
  return latest;
}

export function directoryDocumentFlags(
  expiries: ReturnType<typeof latestDocumentExpiries>,
  today: string,
  nearDeadline: string,
  passportDeadline?: string,
) {
  const values = [...expiries.values()];
  const passport = expiries.get("passport");
  return {
    expired: values.some(document => document.expires_on < today),
    expiring: values.some(document => document.expires_on >= today && document.expires_on <= nearDeadline),
    passportReview: Boolean(passport && passportDeadline && passport.expires_on < passportDeadline)
  };
}
