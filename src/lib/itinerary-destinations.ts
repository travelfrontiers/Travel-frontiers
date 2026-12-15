import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

export type Geo = { lat: number; lon: number };
type Candidate = Geo & { country?: string };
export type LocatedStop = { areas?:string[];origin?:string;day?:number;pending?:boolean;date?:string;label: string; geo: Geo; mode?: string; excursion?: boolean; duration?:string; gap?:boolean };

// Approximate WGS84 city centres, intentionally not transport stations.
const knownCities: ReadonlyArray<readonly [number, number, ...string[]]> = [
    [23.129, 113.264, "Guangzhou", "Cantão", "Canton"],
    [22.543, 114.057, "Shenzhen", "Shenzen", "Shen Zhen", "深圳"],
    [24.778, 110.494, "Yangshuo"],
    [25.274, 110.290, "Guilin"],
    [29.117, 110.479, "Zhangjiajie"],
    [22.320, 114.169, "Hong Kong", "Hong-Kong"],
    // GeoNames 1818609 is an island, not a city in the bundled cities15000 index.
    [22.26137, 113.94072, "Ilha de Lantau", "Lantau", "Lantau Island"],
    [22.198, 113.543, "Macau", "Macao"],
    [38.722, -9.139, "Lisboa", "Lisbon"],
    [41.149, -8.611, "Porto", "Oporto"],
    [37.019, -7.930, "Faro"],
    [40.417, -3.704, "Madrid"],
    [41.385, 2.173, "Barcelona"],
    [48.857, 2.352, "Paris"],
    [51.507, -0.128, "Londres", "London"],
    [41.903, 12.496, "Roma", "Rome"],
    [37.984, 23.728, "Atenas", "Athens"],
    [35.682, 139.759, "Tóquio", "Tokyo"],
    [34.694, 135.502, "Osaka"],
    [35.012, 135.768, "Quioto", "Kyoto"],
    [34.385, 132.455, "Hiroshima"],
    [34.685, 135.804, "Nara"],
    [34.278, 132.306, "Miyajima", "Itsukushima"],
    [34.885, 135.800, "Uji"],
    [35.319, 139.546, "Kamakura"],
    [13.756, 100.502, "Bangkok"],
    [18.788, 98.985, "Chiang Mai"],
    [1.352, 103.820, "Singapura", "Singapore"],
    [3.139, 101.687, "Kuala Lumpur"],
    [21.028, 105.834, "Hanói", "Hanoi"],
    [16.054, 108.202, "Da Nang"],
    [10.824, 106.630, "Ho Chi Minh", "Cidade de Ho Chi Minh", "Saigão", "Saigon"],
];


const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[-\s]+/g, " ").trim();
const aliases = new Map(knownCities.flatMap(([lat, lon, ...names]) =>
    names.map(name => [normalize(name), { lat, lon }] as const)));
let cache: Map<string, Candidate[]> | undefined;

function index() {
    if (cache) return cache;
    const records = new Map<string, Candidate[]>();
    const file = join(process.cwd(), "src", "data", "itinerary-geonames-cities.tsv.gz");
    try {
        for (const row of gunzipSync(readFileSync(file)).toString("utf8").split("\n")) {
            const [name, lat, lon, country] = row.split("|");
            const place = { lat: Number(lat), lon: Number(lon), country };
            if (!name || !Number.isFinite(place.lat) || !Number.isFinite(place.lon)) continue;
            const key = normalize(name);
            const current = records.get(key);
            if (current) current.push(place); else records.set(key, [place]);
        }
    } catch (error) {
        console.warn("itinerary_coordinates_index_unavailable", error instanceof Error ? error.name : "unknown");
    }
    cache = records;
    return records;
}

const regions = new Intl.DisplayNames(["pt-PT"], {type:"region",fallback:"none"});
const regionsEnglish = new Intl.DisplayNames(["en"], {type:"region",fallback:"none"});
function matchesRegion(candidate: Candidate, hint: string) {
    const code = candidate.country;
    return Boolean(code && [code, regions.of(code), regionsEnglish.of(code)]
        .some(value => value && normalize(value) === normalize(hint)));
}
function candidates(label: string): Candidate[] {
    if(normalize(label)==="nykko")return candidates("Nikko");
    const exact = aliases.get(normalize(label));
    if (exact) return [exact];
    const qualified = /^(.+?)[,(]\s*([^,)]+)\)?$/.exec(label);
    if (qualified) {
        const [name, region] = qualified.slice(1);
        const first=aliases.get(normalize(name)),second=aliases.get(normalize(region));
        if(first&&second&&first.lat===second.lat&&first.lon===second.lon)return [first];
        return (index().get(normalize(name)) ?? []).filter(candidate => matchesRegion(candidate, region));
    }
    const names = label.replace(/\s*\(([^)]+)\)$/,"/$1").split("/").map(normalize).filter(Boolean);
    if (names.length > 1) {
        const shared = names.map(name => aliases.get(name));
        return shared[0] && shared.every(place => place === shared[0] ||
            (place?.lat === shared[0]?.lat && place?.lon === shared[0]?.lon)) ? [shared[0]] : [];
    }
    return index().get(normalize(label)) ?? [];
}

const radians = Math.PI / 180;
export function distance(a: Geo, b: Geo): number {
    const dLat = (b.lat - a.lat) * radians, dLon = (b.lon - a.lon) * radians;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(dLon / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(Math.min(1, s)));
}

function overridesFrom(input: string) {
    const byName = new Map<string, Geo>();
    for (const line of input.split("\n").map(line => line.trim()).filter(Boolean)) {
        const match = /^([^|]+)\|\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*$/.exec(line);
        const lat = Number(match?.[2]), lon = Number(match?.[3]);
        if (!match || !normalize(match[1]) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
            throw new TypeError("Em Capa e informações → Coordenadas do mapa, usa: Destino | latitude, longitude (com ponto decimal).");
        }
        const key = normalize(match[1]);
        if (byName.has(key)) throw new TypeError("Indica apenas um par de coordenadas por destino.");
        byName.set(key, {lat, lon});
    }
    // A previous draft may have a manual pin under the English or short name.
    if(byName.has("nykko")&&!byName.has("nikko"))byName.set("nikko",byName.get("nykko")!);
    const pin = byName.get("lantau") ?? byName.get("lantau island");
    if (pin && !byName.has("ilha de lantau")) byName.set("ilha de lantau",pin);
    if(byName.has("shenzen")&&!byName.has("shenzhen"))byName.set("shenzhen",byName.get("shenzen")!);
    return byName;
}

export function resolveItineraryStops(route: string[], overrides = "", unplaced?:string[]): LocatedStop[] {
    const override = overridesFrom(overrides);
    const resolved = route.map(label => label.replace(/\s+/g," ").trim()).filter(Boolean).map(label => {
        const saved = override.get(normalize(label));
        const options = saved ? [saved] : candidates(label);
        return { label, options, geo: options.length === 1 ? options[0] : undefined };
    });
    if (!resolved.length && !unplaced) throw new TypeError("Adiciona os destinos do circuito em Capa e informações → Destinos para criar o mapa.");
    // Disambiguate by genuinely located neighbours, but only with a clear, nearby match.
    for (const [i, stop] of resolved.entries()) {
        if (stop.geo || stop.options.length < 2) continue;
        const before = resolved.slice(0,i).findLast(place => place.geo)?.geo;
        const after = resolved.slice(i+1).find(place => place.geo)?.geo;
        const anchors = [before, after].filter((place): place is Geo => Boolean(place));
        if (!anchors.length) continue;
        const rank = stop.options.map(geo => ({ geo, km: Math.min(...anchors.map(anchor => distance(geo,anchor))) }))
            .sort((a,b) => a.km-b.km);
        if (rank[0].km <= 525 && rank[1].km > rank[0].km + 170) stop.geo = rank[0].geo;
    }
    const missing = resolved.filter(stop => !stop.geo).map(stop => stop.label);
    if(unplaced) unplaced.push(...missing);
    if (missing.length && !unplaced) {
        throw new TypeError("Faltam coordenadas confirmadas para: " + missing.join(", ") +
            ". Em Capa e informações → Destinos, acrescenta o país ou preenche Coordenadas do mapa.");
    }
    return resolved.flatMap(({label,geo},i) => geo?[{label,geo,...(i>0&&!resolved[i-1].geo?{gap:true}:{})}]:[]);
}

// Suggest a single edit or a transposition. Only the editor can accept a correction.
export function checkExcursion(base:string,place:string,pins=""){
    const missing:string[]=[];
    const stops=resolveItineraryStops([base,place],pins,missing);
    if(!base||missing.includes(base))return {error:"Confirma primeiro a localização da base.",options:[]};
    if(!place||normalize(base)===normalize(place))return {error:"Escolhe um destino diferente da base.",options:[]};
    if(stops.length===2){
        const km=Math.round(distance(stops[0].geo,stops[1].geo));
        if(!km)return {error:"Este local coincide com a base.",options:[]};
        return {km,country:(stops[1].geo as Candidate).country,options:[]};
    }
    const key=normalize(place);
    const nearby=(name:string)=>{
        if(Math.abs(name.length-key.length)>1||key.length<4)return false;
        let i=0;
        while(i<name.length&&name[i]===key[i])i++;
        if(name.length!==key.length)return name.slice(i+Number(name.length>key.length))===key.slice(i+Number(key.length>name.length));
        return name.slice(i+1)===key.slice(i+1)||name[i]===key[i+1]&&name[i+1]===key[i]&&name.slice(i+2)===key.slice(i+2);
    };
    const exact=candidates(place);
    const options=(exact.length?exact.map(c=>({name:place,c})):
        [...index()].filter(([name])=>nearby(name)).flatMap(([name,cs])=>cs.map(c=>({name:name.replace(/\b[a-z]/g,s=>s.toUpperCase()),c}))))
        .sort((a,b)=>distance(a.c,stops[0].geo)-distance(b.c,stops[0].geo))
        .map(({name,c})=>c.country&&candidates(name).length>1?name+", "+c.country:name);
    return {error:exact.length?"Há vários destinos. Indica o país.":"Local não encontrado. Confirma o nome ou escolhe uma sugestão.",options:[...new Set(options)].slice(0,4)};
}
