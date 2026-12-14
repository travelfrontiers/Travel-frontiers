import { readBounded } from "./studio-request";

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
// Keep the full PDF comfortably below the response cap even with all photo slots filled.
const maxPhotoBytes = 176 * 1024;
const maxPhotos = 25;
const searchConcurrency = 4;

function photoQuery(value: string) {
    // The editor and the writer both use forms like "Senso-ji, Tokyo".
    const query = value.normalize("NFC").trim().replace(/\s*[,，]\s*/gu, " ").replace(/\s+/g, " ");
    if (/\b(?:airport|airline|aeroporto|station|railway|metro)\b/i.test(query)) return "";
    return /^[\p{L}][\p{L}\p{M}\d ()'’-]{2,100}$/u.test(query) ? query : "";
}

function plainMetadata(value: string) {
    return value.replace(/<[^>]*>/g, "").replace(/&(amp|quot|apos|nbsp|lt|gt|#39);/gi, entity => {
        return ({ "&amp;": "&", "&quot;": '"', "&apos;": "'", "&nbsp;": " ", "&lt;": "<", "&gt;": ">", "&#39;": "'" } as Record<string, string>)[entity.toLowerCase()];
    }).replace(/\s+/g, " ").trim().slice(0, 160);
}

async function photoFor(query: string, signal: AbortSignal, landscape = false, addLandscapeTerm = landscape): Promise<ItineraryPhoto | null> {
    try {
        const params = new URLSearchParams({
            action: "query", generator: "search", gsrnamespace: "6", gsrsearch: query + (addLandscapeTerm ? " landscape" : "") + " filetype:bitmap", gsrlimit: "8",
            prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: landscape ? "1280" : "640",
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
                !image.thumbwidth || !image.thumbheight || image.thumbwidth / image.thumbheight < (landscape ? 1.35 : 1.15)) continue;
            const response = await fetch(imageUrl, { headers, redirect: "error", signal });
            const type = response.headers.get("content-type")?.split(";")[0];
            if (!response.ok || (type !== "image/jpeg" && type !== "image/png")) {
                await response.body?.cancel();
                continue;
            }
            try {
                const buffer = await readBounded(response.body, landscape ? 520 * 1024 : maxPhotoBytes);
                const valid = type === "image/jpeg" ? buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
                    : buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
                if (!valid) continue;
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

export async function loadItineraryPhotos(cover: string, days: string[]) {
    const requested = [cover, ...days].map(photoQuery);
    const coverQuery = requested[0];
    const dayQueries = [...new Map(requested.slice(1).filter(query => query && query.toLowerCase() !== coverQuery.toLowerCase())
        .map(query => [query.toLowerCase(), query])).values()];
    // The PDF can supply a bundled or illustrative cover without a search query.
    const dayLimit = maxPhotos - 1;
    const firstPass=Math.min(14,dayLimit);
    const sampled = dayQueries.length <= firstPass ? dayQueries : Array.from({ length: firstPass }, (_, index) =>
        dayQueries[Math.round(index * (dayQueries.length - 1) / (firstPass - 1))]);
    const sampledKeys = new Set(sampled.map(query => query.toLowerCase()));
    const spare = dayQueries.filter(query => !sampledKeys.has(query.toLowerCase()));
    const found = new Map<string, ItineraryPhoto>();
    const used = new Set<string>();
    const signal = AbortSignal.timeout(19_000);
    let dayCount = 0;
    let remaining=2700*1024;

    // Keep the first pass distributed across the trip. If it leaves empty slots,
    // try the days left out of the sample rather than stopping at the query limit.
    async function add(queries: string[]) {
        for (let index = 0; index < queries.length && !signal.aborted && dayCount < dayLimit;) {
            const size = Math.min(searchConcurrency, dayLimit - dayCount);
            const batch = queries.slice(index, index + size);
            index += batch.length;
            const photos = await Promise.all(batch.map(async query => {
                const isCover = query === coverQuery;
                return await photoFor(query, signal, isCover)
                    ?? (isCover && !signal.aborted ? await photoFor(query, signal, true, false) : null);
            }));
            photos.forEach((photo, offset) => {
                if (!photo || used.has(photo.source)||photo.buffer.length>remaining) return;
                remaining-=photo.buffer.length;
                const query = batch[offset];
                found.set(query.toLowerCase(), photo);
                used.add(photo.source);
                if (query !== coverQuery) dayCount++;
            });
        }
    }

    await add([coverQuery, ...sampled].filter(Boolean));
    await add(spare);
    const shown = new Set<string>();
    return requested.map(query => {
        const key = query.toLowerCase();
        const photo = found.get(key);
        if (!photo || shown.has(key)) return null;
        shown.add(key);
        return photo;
    });
}
