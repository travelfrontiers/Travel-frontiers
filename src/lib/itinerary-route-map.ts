import { drawItineraryBasemap } from "./itinerary-basemap";
import { distance, type Geo, type LocatedStop } from "./itinerary-destinations";

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number };

const navy = "#0D2334";
const muted = "#456071";
const accent = "#9C410D";
const radians = Math.PI / 180;
export const itineraryRouteMapHeight = 640;
const h = itineraryRouteMapHeight;

export function drawItineraryRouteMap(pdf: PDFKit.PDFDocument, stops: LocatedStop[], box: Box): number {
    const { x, y, width: w } = box;
    const palette:Record<string,string>={flight:"#6C4588",train:"#A64513",road:"#0C6958",boat:"#145B9C",other:"#667682"};
    const original = { x: pdf.x, y: pdf.y };

    const text = (value: string, tx: number, ty: number, size: number, color: string, width: number, bold = false) => {
        pdf.font(/[\u3000-\u9fff\uac00-\ud7af]/u.test(value)?"CJK":bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color);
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
        text("Mapa do circuito", x + 12, y + 13, 16, navy, w - 24, true);
        text("Localizações aproximadas · linhas diretas, não trajetos reais", x + 12, y + 34, 10, muted, w - 24);

        const plot = { x: x + 13, y: y + 57, w: w - 26, h: 400 };
        pdf.roundedRect(plot.x, plot.y, plot.w, plot.h, 6).fill("#D5EAF1");

        const points: Point[] = [];
        const labels: Array<{ x: number; y: number; w: number; h: number }> = [];
        {
            const actual = stops.map(s => s.geo);
            const sorted = actual.map(p => p.lon).sort((a,b)=>a-b);
            let gap = -1, cut = sorted[0];
            sorted.forEach((v,i)=>{
                const next = sorted[i+1] ?? sorted[0]+360;
                if (next-v > gap) { gap=next-v; cut=sorted[(i+1)%sorted.length]; }
            });
            const geo = actual.map(p=>({lat:p.lat,lon:p.lon < cut ? p.lon+360 : p.lon}));
            const lats = geo.map(p => p.lat), lons = geo.map(p => p.lon);
            const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
            const lon0 = (Math.min(...lons) + Math.max(...lons)) / 2;
            const ratio = Math.max(0.06, Math.cos(lat0 * radians));
            const spanX = Math.max(0.75, (Math.max(...lons) - Math.min(...lons)) * ratio);
            const spanY = Math.max(0.75, Math.max(...lats) - Math.min(...lats));
            const scale = Math.min((plot.w - 106) / spanX, (plot.h - 106) / spanY);
            const cx = plot.x + plot.w / 2, cy = plot.y + plot.h / 2;
            const project = (p: Geo): Point => ({ x: cx + (p.lon - lon0) * ratio * scale, y: cy - (p.lat - lat0) * scale });
            points.push(...geo.map(project));
            const dx = plot.w / (2 * ratio * scale), dy = plot.h / (2 * scale);
            pdf.save();
            pdf.roundedRect(plot.x, plot.y, plot.w, plot.h, 6).clip();
            for (const shift of [-360, 0, 360, 720]) {
                const west = lon0-dx-shift, east = lon0+dx-shift;
                if (east < -180 || west > 180) continue;
                drawItineraryBasemap(pdf,[west,lat0-dy,east,lat0+dy],(lon,lat)=>project({lon:lon+shift,lat}));
            }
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
        }

        points.forEach((p,i)=>{
            if (!i||stops[i].gap)return;
            const prev=points[i-1];
            pdf.strokeColor(palette[stops[i].mode??"other"]??palette.other).lineWidth(2.1).dash(5,{space:3})
                .moveTo(prev.x,prev.y).lineTo(p.x,p.y).stroke().undash();
        });
        ["Voo","Comboio","Estrada","Barco","Outras"].forEach((name,i)=>{
            const left=x+17+92*i;
            pdf.rect(left,y+467,9,9).fill(Object.values(palette)[i]);
            text(name,left+13,y+467,8.5,navy,74,true);
        });
        const dots: Point[] = [];
        points.forEach((p, i) => {
            let at = p;
            // Plot true coordinates as anchors. Shift only the number badge when places overlap visually.
            {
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
            pdf.circle(at.x, at.y, 10).fillAndStroke(stops[i].excursion?accent:navy, "#FFFFFF");
            const number = String(i + 1);
            pdf.font("Helvetica-Bold").fontSize(10);
            text(number, at.x - pdf.widthOfString(number) / 2, at.y - 5.7, 10, "#FFFFFF", 16, true);
        });

        {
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
        stops.slice(0,12).forEach((stop, i) => {
            const km = i ? Math.round(distance(stops[i - 1].geo, stop.geo)) : 0;
            const tx = x + 14 + cell * (i % cols), ty = y + 502 + 17 * Math.floor(i / cols);
            const suffix = stop.gap?"":stop.duration&&stop.duration.length<=13?stop.duration:km ? `~${km} km` : "";
            pdf.font("Helvetica-Bold").fontSize(10);
            const suffixWidth = suffix ? pdf.widthOfString(suffix) + 10 : 0;
            text(`${i + 1}. ${stop.label}`, tx, ty, 11, navy, cell - suffixWidth - 14, true);
            if (suffix) text(suffix, tx + cell - suffixWidth - 12, ty, 10, muted, suffixWidth);
        });
        text("Laranja · excursão. Distâncias em linha reta. Durações indicativas quando disponíveis.",
            x + 14, y + 614, 9, muted, w - 28);
        text("Base: Natural Earth · Localizações: GeoNames (CC BY 4.0) e coordenadas do roteiro",
            x + 14, y + 627, 8, muted, w - 28);
        pdf.link(x + 14, y + 627, w - 28, 12, "https://www.geonames.org/export/");
    } finally {
        pdf.restore();
        pdf.x = original.x;
        pdf.y = original.y;
    }
    return h;
}
