import { drawItineraryBasemap } from "./itinerary-basemap";
import type { Itinerary } from "./itinerary-word";

type Geo = { lat: number; lon: number };
type Stop = { label: string; key: string; geo?: Geo };
type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number };

const navy = "#0D2334";
const muted = "#456071";
const accent = "#9C410D";
const maxStops = 12;
export const itineraryRouteMapHeight = 640;
const h = itineraryRouteMapHeight;

// Approximate WGS84 city centres, intentionally not transport stations.
const knownCities: ReadonlyArray<readonly [number, number, ...string[]]> = [
    [23.129, 113.264, "Guangzhou", "Cantão", "Canton"],
    [22.543, 114.057, "Shenzhen"],
    [24.778, 110.494, "Yangshuo"],
    [25.274, 110.290, "Guilin"],
    [29.117, 110.479, "Zhangjiajie"],
    [22.320, 114.169, "Hong Kong", "Hong-Kong"],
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
    [13.756, 100.502, "Bangkok"],
    [18.788, 98.985, "Chiang Mai"],
    [1.352, 103.820, "Singapura", "Singapore"],
    [3.139, 101.687, "Kuala Lumpur"],
    [21.028, 105.834, "Hanói", "Hanoi"],
    [16.054, 108.202, "Da Nang"],
    [10.824, 106.630, "Ho Chi Minh", "Cidade de Ho Chi Minh", "Saigão", "Saigon"],
];

function normalize(value: string) {
    return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[-\s]+/g, " ").trim();
}

const coords = new Map(knownCities.flatMap(([lat, lon, ...aliases]) => aliases.map(alias => [
    normalize(alias), { lat, lon },
] as const)));

function match(label: string): Geo | undefined {
    const exact = coords.get(normalize(label));
    if (exact) return exact;
    // Allow exact slash/parenthetical aliases, but never guess from prose or from one of several cities.
    const options = label.replace(/[()]/g, "/").split("/").map(normalize).filter(Boolean);
    const found = options.map(option => coords.get(option));
    return found[0] && found.every(geo => geo?.lat === found[0]?.lat && geo?.lon === found[0]?.lon) ? found[0] : undefined;
}

function readStops(itinerary: Pick<Itinerary, "route">): Stop[] {
    const out: Stop[] = [];
    for (const raw of itinerary.route) {
        const label = raw.replace(/\s+/g, " ").trim();
        if (!label) continue;
        const geo = match(label);
        const key = geo ? `${geo.lat},${geo.lon}` : normalize(label);
        if (key !== out.at(-1)?.key) out.push({ label, key, geo });
    }
    return out;
}

const radians = Math.PI / 180;
function distance(a: Geo, b: Geo): number {
    const dLat = (b.lat - a.lat) * radians, dLon = (b.lon - a.lon) * radians;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(dLon / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(Math.min(1, s)));
}

export function drawItineraryRouteMap(pdf: PDFKit.PDFDocument, itinerary: Pick<Itinerary, "route">, box: Box): number {
    const all = readStops(itinerary);
    if (all.length < 2) return 0;
    const stops = all.slice(0, maxStops);
    const mapped = all.length <= maxStops && all.every(s => s.geo !== undefined) &&
        Math.max(...all.map(s => s.geo!.lon)) - Math.min(...all.map(s => s.geo!.lon)) <= 180;
    const { x, y, width: w } = box;
    const original = { x: pdf.x, y: pdf.y };

    const text = (value: string, tx: number, ty: number, size: number, color: string, width: number, bold = false) => {
        pdf.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color);
        let short = value;
        if (pdf.widthOfString(short) > width) {
            short = Array.from(value).slice(0, 100).join("");
            while (short && pdf.widthOfString(short + "…") > width) short = Array.from(short).slice(0, -1).join("");
            short += "…";
        }
        pdf.text(short, tx, ty, { lineBreak: false });
    };
    pdf.save();
    try {
        pdf.roundedRect(x, y, w, h, 10).fill("#F4F8F7");
        text(mapped ? "Mapa do circuito" : "Esquema do circuito", x + 12, y + 13, 16, navy, w - 24, true);
        text(mapped ? "Centros aproximados das cidades · linhas diretas, não trajetos reais"
            : "Ordem das paragens · sem escala geográfica", x + 12, y + 34, 10, muted, w - 24);

        const plot = { x: x + 13, y: y + 57, w: w - 26, h: 430 };
        pdf.roundedRect(plot.x, plot.y, plot.w, plot.h, 6).fill(mapped ? "#D5EAF1" : "#E7F1EF");

        const points: Point[] = [];
        const labels: Array<{ x: number; y: number; w: number; h: number }> = [];
        if (mapped) {
            const geo = stops.map(s => s.geo!);
            const lats = geo.map(p => p.lat), lons = geo.map(p => p.lon);
            const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
            const lon0 = (Math.min(...lons) + Math.max(...lons)) / 2;
            const ratio = Math.cos(lat0 * radians);
            const spanX = Math.max(0.06, (Math.max(...lons) - Math.min(...lons)) * ratio);
            const spanY = Math.max(0.06, Math.max(...lats) - Math.min(...lats));
            const scale = Math.min((plot.w - 106) / spanX, (plot.h - 106) / spanY);
            const cx = plot.x + plot.w / 2, cy = plot.y + plot.h / 2;
            const project = (p: Geo): Point => ({ x: cx + (p.lon - lon0) * ratio * scale, y: cy - (p.lat - lat0) * scale });
            points.push(...geo.map(project));
            const dx = plot.w / (2 * ratio * scale), dy = plot.h / (2 * scale);
            pdf.save();
            pdf.roundedRect(plot.x, plot.y, plot.w, plot.h, 6).clip();
            drawItineraryBasemap(pdf, [lon0 - dx, lat0 - dy, lon0 + dx, lat0 + dy],
                (lon, lat) => project({ lon, lat }));
            pdf.restore();
            const regionalLabels = [
                { name: "CHINA", lon: 113.1, lat: 27.1 },
                { name: "VIETNAME", lon: 106.3, lat: 21.3 },
                { name: "MAR DO SUL DA CHINA", lon: 115.3, lat: 21.1 },
                { name: "TAIWAN", lon: 120.95, lat: 23.8 },
            ];
            if (lat0 > 18 && lat0 < 34 && lon0 > 102 && lon0 < 122 && dx < 13) {
                for (const { name, lon, lat } of regionalLabels) {
                    const p = project({ lon, lat });
                    const fontSize = 9;
                    const tw = pdf.font("Helvetica-Bold").fontSize(fontSize).widthOfString(name);
                    if (p.x - tw/2 < plot.x + 8 || p.x + tw/2 > plot.x + plot.w - 8 ||
                        p.y < plot.y + 16 || p.y > plot.y + plot.h - 13 ||
                        points.some(point => Math.abs(point.x - p.x) < tw/2 + 22 && Math.abs(point.y - p.y) < 22)) continue;
                    text(name, p.x - tw/2, p.y - 5, fontSize, "#5C756F", tw + 1, true);
                    labels.push({ x: p.x - tw/2 - 3, y: p.y - 7, w: tw + 6, h: 14 });
                }
            }
            text("N", plot.x + plot.w - 20, plot.y + 8, 10, navy, 11, true);
            pdf.strokeColor(navy).lineWidth(0.8).moveTo(plot.x + plot.w - 16, plot.y + 20).lineTo(plot.x + plot.w - 16, plot.y + 35).stroke();
        } else {
            const cols = Math.min(6, stops.length);
            for (let i = 0; i < stops.length; i += 1) {
                const col = i < cols ? i : cols - 1 - (i - cols);
                points.push({ x: plot.x + (col + 0.5) * plot.w / cols, y: plot.y + (stops.length <= cols ? plot.h / 2 : i < cols ? plot.h / 3 : 2 * plot.h / 3) });
            }
        }

        pdf.strokeColor(accent).lineWidth(2.2).dash(6, { space: 4 });
        points.forEach((p, i) => { if (!i) pdf.moveTo(p.x, p.y); else pdf.lineTo(p.x, p.y); });
        pdf.stroke().undash();

        const dots: Point[] = [];
        points.forEach((p, i) => {
            let at = p;
            // Plot true coordinates as anchors. Shift only the number badge when places overlap visually.
            if (mapped) {
                const shifts = [[0, 0], ...[25, 45, 70, 95].flatMap(radius =>
                    Array.from({length: 12}, (_, step) => [radius * Math.cos(step * Math.PI / 6), radius * Math.sin(step * Math.PI / 6)]))];
                for (const [dx, dy] of shifts) {
                    const test = { x: p.x + dx, y: p.y + dy };
                    if (test.x < plot.x + 13 || test.x > plot.x + plot.w - 13 || test.y < plot.y + 13 || test.y > plot.y + plot.h - 13) continue;
                    if (dots.every(d => Math.hypot(d.x - test.x, d.y - test.y) >= 25)) { at = test; break; }
                }
                if (at !== p) {
                    pdf.strokeColor(muted).lineWidth(0.7).moveTo(p.x, p.y).lineTo(at.x, at.y).stroke();
                    pdf.circle(p.x, p.y, 1.7).fill(accent);
                }
            }
            dots.push(at);
            pdf.circle(at.x, at.y, 10).fillAndStroke(navy, "#FFFFFF");
            const number = String(i + 1);
            pdf.font("Helvetica-Bold").fontSize(10);
            text(number, at.x - pdf.widthOfString(number) / 2, at.y - 5.7, 10, "#FFFFFF", 16, true);
        });

        if (mapped) {
            labels.push(...dots.map(p => ({ x: p.x - 12, y: p.y - 12, w: 24, h: 24 })));
            const size = 8.5;
            for (const [i, p] of dots.entries()) {
                const name = stops[i].label;
                const tw = pdf.font("Helvetica-Bold").fontSize(size).widthOfString(name);
                if (tw > 120) continue; // Long labels remain in the legend.
                const bw = tw + 9, bh = 15;
                const place = [[p.x+13,p.y-7],[p.x-bw-13,p.y-7],[p.x-bw/2,p.y-29],[p.x-bw/2,p.y+14]]
                    .map(([x,y])=>({x,y,w:bw,h:bh}))
                    .find(l => l.x > plot.x+5 && l.y > plot.y+5 && l.x+l.w < plot.x+plot.w-5 &&
                        l.y+l.h < plot.y+plot.h-5 && !labels.some(b=>l.x < b.x+b.w && b.x < l.x+l.w && l.y < b.y+b.h && b.y < l.y+l.h));
                if (!place) continue;
                labels.push(place);
                pdf.roundedRect(place.x, place.y, place.w, place.h, 3).fill("#F9FCFB");
                text(name, place.x + 4, place.y + 3, size, navy, tw + 1, true);
            }
        }

        const cols = 2, cell = (w - 28) / cols;
        stops.forEach((stop, i) => {
            const km = i && mapped ? Math.max(1, Math.round(distance(stops[i - 1].geo!, stop.geo!))) : 0;
            const tx = x + 14 + cell * (i % cols), ty = y + 502 + 17 * Math.floor(i / cols);
            const suffix = km ? `~${km} km` : "";
            pdf.font("Helvetica-Bold").fontSize(10);
            const suffixWidth = suffix ? pdf.widthOfString(suffix) + 10 : 0;
            text(`${i + 1}. ${stop.label}`, tx, ty, 11, navy, cell - suffixWidth - 14, true);
            if (suffix) text(suffix, tx + cell - suffixWidth - 12, ty, 10, muted, suffixWidth);
        });
        text(mapped ? "Distância em linha reta desde a paragem anterior; não corresponde ao percurso nem à duração."
            : all.length > maxStops ? `Mostra ${maxStops} de ${all.length} paragens; consulta a lista completa das etapas.`
            : "Sem coordenadas verificadas para todas as paragens; não são indicadas distâncias.", x + 14, y + 614, 9, muted, w - 28);
        if (mapped) text("Base cartográfica: Natural Earth · costas e fronteiras generalizadas",
            x + 14, y + 627, 8, muted, w - 28);
    } finally {
        pdf.restore();
        pdf.x = original.x;
        pdf.y = original.y;
    }
    return h;
}
