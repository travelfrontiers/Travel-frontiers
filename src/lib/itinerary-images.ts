import { readBounded } from "./studio-request";
import { itineraryPhotoLimit } from "./itinerary-guide";

type CommonsMetadata = Record<string, { value?: string }>;
type CommonsPage = {
    index?: number;
    imageinfo?: {
        thumburl?: string; thumbwidth?: number; thumbheight?: number; descriptionurl?: string;
        extmetadata?: CommonsMetadata;
    }[];
};

export type ItineraryPhoto = {
    buffer: Buffer; type: "jpg" | "png"; width: number; height: number;
    location: string; author: string; license: string; source: string; licenseUrl?: string;
};

const headers = { "User-Agent": "TravelFrontiersItinerary/1.0 (https://www.travelfrontiers.pt)" };
const photoHosts = new Set(["https://upload.wikimedia.org", "https://thumb.wikimedia.org"]);
const sourceHost = "https://commons.wikimedia.org";
const maxPhotoBytes = 500 * 1024;
const photoBatchTimeout = 36_000;
const photoAttemptTimeout = 7_000;

// Broaden only by removing photographic qualifiers, never by substituting a different destination.
function simplerPhotoQuery(query: string) {
    return photoQuery(query
        .replace(/\([^)]*\)/g, " ")
        .replace(/\s+(?:at sunset|at sunrise|by night|at night|aerial view|panoramic view|skyline view|daytime view)\b/gi, " ")
        .trim());
}

function photoQuery(value: string) {
    const query = value.trim().replace(/\s+/g, " ");
    if (/\b(?:airport|airline|aeroporto|station|railway|metro)\b/i.test(query)) return "";
    return /^[\p{L}][\p{L}\p{M}\d ()'’-]{2,100}$/u.test(query) ? query : "";
}

function plainMetadata(value: string) {
    return value.replace(/<[^>]*>/g, "").replace(/&(amp|quot|apos|nbsp|lt|gt|#39);/gi, entity => {
        return ({ "&amp;": "&", "&quot;": '"', "&apos;": "'", "&nbsp;": " ", "&lt;": "<", "&gt;": ">", "&#39;": "'" } as Record<string, string>)[entity.toLowerCase()];
    }).replace(/\s+/g, " ").trim().slice(0, 160);
}

async function photoFor(query: string, signal: AbortSignal, used: Set<string>, firstPass = true): Promise<ItineraryPhoto | null> {
    try {
        const params = new URLSearchParams({
            action: "query", generator: "search", gsrnamespace: "6", gsrsearch: query + " filetype:bitmap", gsrlimit: firstPass ? "10" : "8",
            prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: firstPass ? "800" : "640",
            iiextmetadatafilter: "Artist|Attribution|LicenseShortName|LicenseUrl|Restrictions",
            format: "json", formatversion: "2",
        });
        const result = await fetch(sourceHost + "/w/api.php?" + params, { headers, signal });
        if (!result.ok) return null;
        const { query: found } = await result.json() as { query?: { pages?: CommonsPage[] } };
        const candidates = (found?.pages ?? []).sort((a, b) => (a.index ?? 9) - (b.index ?? 9));
        for (const candidate of candidates) {
            const image = candidate.imageinfo?.[0];
            const metadata = image?.extmetadata;
            const license = metadata?.LicenseShortName?.value ?? "";
            if (!image || metadata?.Restrictions?.value?.trim() ||
                !/^(?:CC BY(?:-SA)? [1-4]\.0|CC0(?: 1\.0)?|Public domain)$/i.test(license)) continue;
            const author = plainMetadata(metadata?.Attribution?.value || metadata?.Artist?.value || "");
            if (!author && /^CC BY/i.test(license)) continue;
            const imageUrl = URL.parse(image.thumburl ?? "");
            const source = URL.parse(image.descriptionurl ?? "");
            const licenseUrl = URL.parse(metadata?.LicenseUrl?.value ?? "");
            const licenseLink = licenseUrl?.origin === "https://creativecommons.org" ? licenseUrl.href : undefined;
            if (/^CC BY/i.test(license) && !licenseLink) continue;
            if (!imageUrl || !photoHosts.has(imageUrl.origin) || !source || source.origin !== sourceHost ||
                !image.thumbwidth || !image.thumbheight || image.thumbwidth / image.thumbheight < 1.05 || used.has(source.href)) continue;
            const response = await fetch(imageUrl, { headers, redirect: "error", signal });
            const type = response.headers.get("content-type")?.split(";")[0];
            if (!response.ok || (type !== "image/jpeg" && type !== "image/png")) {
                await response.body?.cancel();
                continue;
            }
            try {
                const buffer = await readBounded(response.body, maxPhotoBytes);
                const valid = type === "image/jpeg" ? buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
                    : buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
                if (!valid || used.has(source.href)) continue;
                used.add(source.href);
                return {
                    buffer, type: type === "image/jpeg" ? "jpg" : "png", width: image.thumbwidth, height: image.thumbheight,
                    location: query, author, license, source: source.href, licenseUrl: licenseLink,
                };
            } catch {
                if (signal.aborted) return null;
            }
        }
    } catch {
        // Photos are optional when Commons is unavailable or throttled.
    }
    return null;
}

export function selectItineraryPhotoQueries(cover: string, days: string[], bases: readonly string[] = []) {
    const requested = [cover, ...days].map(photoQuery);
    const coverQuery = requested[0];
    const seen = new Set([coverQuery.toLowerCase(), ""]);
    const byBase = new Set<string>();
    const candidates = requested.slice(1).flatMap((query, index) => {
        const key = query.toLowerCase();
        if (seen.has(key)) return [];
        seen.add(key);
        const base = (bases[index] ?? "").trim().toLowerCase();
        const representative = !!base && !byBase.has(base);
        if (base) byBase.add(base);
        return [{ query, representative }];
    });
    const dayLimit = itineraryPhotoLimit - (coverQuery ? 1 : 0);
    const takeEvenly = <T>(items: T[], limit: number) => limit < 1 ? [] : items.length <= limit ? items
        : limit === 1 ? [items[0]] : Array.from({ length: limit }, (_, index) =>
            items[Math.round(index * (items.length - 1) / (limit - 1))]);
    const priority = takeEvenly(candidates.filter(({ representative }) => representative), dayLimit);
    const rest = takeEvenly(candidates.filter(({ representative }) => !representative), dayLimit - priority.length);
    return { requested, coverQuery, sampled: [...priority, ...rest].map(({ query }) => query) };
}

export async function loadItineraryPhotos(cover: string, days: string[], bases: readonly string[] = []) {
    const { requested, coverQuery, sampled } = selectItineraryPhotoQueries(cover, days, bases);
    const queries = [coverQuery, ...sampled].filter(Boolean);
    const results = new Map<string, ItineraryPhoto>();
    const signal = AbortSignal.timeout(photoBatchTimeout);
    const used = new Set<string>();
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(4, queries.length) }, async () => {
        while (!signal.aborted && next < queries.length) {
            const query = queries[next++];
            const attempt = () => AbortSignal.any([signal, AbortSignal.timeout(photoAttemptTimeout)]);
            const image = await photoFor(query, attempt(), used);
            if (image) {
                results.set(query.toLowerCase(), image);
                continue;
            }
            if (signal.aborted) break;
            const simplified = simplerPhotoQuery(query);
            if (simplified && simplified !== query) {
                const alternate = await photoFor(simplified, attempt(), used, false);
                if (alternate) results.set(query.toLowerCase(), alternate);
            }
        }
    }));
    const placed = new Set<string>();
    return requested.map(query => {
        const photo = results.get(query.toLowerCase());
        if (!photo || placed.has(photo.source)) return null;
        placed.add(photo.source);
        return photo;
    });
}
