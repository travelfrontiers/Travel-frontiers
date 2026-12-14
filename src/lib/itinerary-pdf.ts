import { readFile } from "node:fs/promises";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import type { ItineraryPhoto } from "./itinerary-images";
import type { Itinerary } from "./itinerary-word";

import { categories, datePT, genericMeal, mapLink, usefulPin, placeName, routeLegs, states, topic, guideSections, transportDetails, type Stay } from "./itinerary-guide";
import { resolveItineraryStops } from "./itinerary-destinations";
import { drawItineraryRouteMap, itineraryRouteMapHeight } from "./itinerary-route-map";

const navy = "#0D2334";
const muted = "#456071";
const orange = "#9C410D";
const sand = "#F8F5ED";
const teal = "#E5F1EF";
const margin = 42;
const width = 511;
const bottom = 785;
const shortDate = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function dateLabel(value: string, format = shortDate) {
    return value ? format.format(new Date(value + "T00:00:00Z")) : "";
}

export async function createItineraryPdf(
    itinerary: Itinerary, images: (ItineraryPhoto | null)[], logo: Buffer,
    stays: Stay[], transitDates: string[], photoQueries?: string[], mapCoordinates?: string,
) {
    const routePlan=routeLegs(itinerary,stays);
    const missing:string[]=[];
    const resolved=resolveItineraryStops(routePlan.map(l=>l.label),mapCoordinates,missing);
    const located=routePlan.filter(leg=>!missing.includes(leg.label));
    const dated=routePlan.some(leg=>leg.date);
    const mapStops=resolved.map((stop,i)=>({
        ...stop,...located[i],gap:stop.gap||(dated&&!located[i]?.date)
    }));
    const pdf = new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false,
        info: { Title: itinerary.title, Author: "Travel Frontiers" } });
    const cjk=/[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/u;
    if(cjk.test(JSON.stringify(itinerary)+JSON.stringify(stays)+images.map(i=>i?.author??"").join(""))){
        pdf.registerFont("CJK",await readFile(join(process.cwd(),"node_modules","@docx-editor.dev","fonts-cjk","assets","NotoSansCJKjp-Regular.otf")));
    }
    const face=(value:string,bold=false)=>cjk.test(value)?"CJK":bold?"Helvetica-Bold":"Helvetica";
    const chunks: Buffer[] = [];
    const result = new Promise<Buffer>((resolve, reject) => {
        pdf.on("data", chunk => chunks.push(chunk));
        pdf.once("end", () => resolve(Buffer.concat(chunks)));
        pdf.once("error", reject);
    });
    // PDFKit caches string image sources. Reuse the logo on every page without embedding it again.
    const logoImage = "data:image/png;base64," + logo.toString("base64");
    let page = 0;
    let y = 0;
    let section = "";
    const pdfText = (value:string) => value.replace(/→/g,"›").replace(/←/g,"‹").replace(/[↔⇄]/g,"/");
    const write = (value: string, x: number, top: number, options: {
        size?: number; bold?: boolean; color?: string; width?: number; link?: string; align?: "left" | "right" | "center";
    } = {}) => {
        pdf.font(face(value,options.bold)).fontSize(options.size ?? 11).fillColor(options.color ?? navy);
        const layout = { width: options.width ?? width, lineGap: 2, link: options.link, align: options.align };
        pdf.text(pdfText(value), x, top, layout);
        return pdf.y;
    };
    function measure(value: string, size: number, textWidth: number, bold = false) {
        return pdf.font(face(value,bold)).fontSize(size)
            .heightOfString(pdfText(value), { width: textWidth, lineGap: 2 });
    }
    function addPage(label: string, background = "#FFFFFF") {
        pdf.addPage();
        page++;
        section = label;
        pdf.rect(0, 0, pdf.page.width, pdf.page.height).fill(background);
        pdf.rect(0, 0, pdf.page.width, 55).fill(navy);
        pdf.image(logoImage, 41, 6, { fit: [49, 43], align: "center", valign: "center" });
        write("TRAVEL FRONTIERS", 100, 23, { size: 10, bold: true, color: "#FFFFFF", width: 160 });
        write(label, 280, 24, { size: 9, color: "#F4D191", width: 273, align: "right" });
        pdf.moveTo(margin, 805).lineTo(margin + width, 805).strokeColor("#D2DDE0").stroke();
        write("TRAVEL FRONTIERS  /  GUIA DE VIAGEM", margin, 814, { size: 8, color: muted });
        write(String(page).padStart(2, "0"), margin, 814, { size: 8, color: orange, align: "right" });
        write("ÍNDICE", 330, 814, {size:8.5,bold:true,color:orange,width:65});
        pdf.goTo(324,806,70,25,"indice");
        y = 72;
    }
    function fit(height: number) {
        if (y + height > bottom) addPage(section);
    }
    function heading(title: string, subtitle?: string) {
        y = write(title, margin, y, { size: 23, bold: true }) + 8;
        if (subtitle) y = write(subtitle, margin, y, { color: muted }) + 14;
    }
    type Cue = "hotel" | "flight" | "transport";
    function icon(kind: Cue, x: number, top: number, color: string) {
        pdf.save().translate(x, top).lineWidth(1.35).lineCap("round").lineJoin("round").strokeColor(color);
        if (kind === "hotel") {
            pdf.path("M1 14 V5 M1 11 H15 V14 M1 8 H5 V11 M5 7 H12 Q15 7 15 10 V11").stroke();
        } else if (kind === "flight") {
            pdf.path("M8 1 L9.5 2.5 L9.5 6 L15 9 V11 L9.5 9.5 V12 L12 14 V15 L8 14 L4 15 V14 L6.5 12 V9.5 L1 11 V9 L6.5 6 V2.5 Z").stroke();
        } else {
            pdf.path("M1.5 8 H14 M10 3.5 L14 8 L10 12.5 M2 4 V12").stroke();
        }
        pdf.restore();
    }
    const transportCue = (route: string): Cue =>
        /\b(voos?|flight|embarque aéreo|avião)\b/i.test(route) ? "flight" : "transport";
    function card(label: string, title: string, detail: string, background = "#FFFFFF", cue?: Cue, compact = false) {
        const inset = cue ? 42 : 16;
        const inner = width - inset - 16;
        const titleSize = compact ? 11 : 13;
        const detailSize = compact ? 9.5 : 10.5;
        const height = (compact ? 27 : 42) + measure(title, titleSize, inner, true) + (detail ? measure(detail, detailSize, inner) : 0);
        fit(height + 10);
        pdf.roundedRect(margin, y, width, height, 10).fillAndStroke(background, "#D7E2E5");
        if (cue) icon(cue, margin + 15, y + (compact ? 10 : 14), orange);
        const titleTop = write(label, margin + inset, y + (compact ? 7 : 10),
            { size: 8.5, bold: true, color: orange, width: inner }) + (compact ? 2 : 5);
        const detailTop = write(title, margin + inset, titleTop, { size: titleSize, bold: true, width: inner }) + 2;
        if (detail) write(detail, margin + inset, detailTop, { size: detailSize, color: muted, width: inner });
        y += height + (compact ? 6 : 10);
    }

    const usedPhotos = new Map<string, ItineraryPhoto>();
    const imageSources = new Map<ItineraryPhoto,string>();
    function showPhoto(item: ItineraryPhoto, x: number, top: number, w: number, h: number) {
        pdf.save().rect(x, top, w, h).clip();
        try {
            let source = imageSources.get(item);
            if (!source) {
                source = `data:image/${item.type === "jpg" ? "jpeg" : "png"};base64,` + item.buffer.toString("base64");
                imageSources.set(item,source);
            }
            pdf.image(source, x, top, {cover:[w,h],align:"center",valign:"center"});
            pdf.link(x, top, w, h, item.source);
            usedPhotos.set(item.source, item);
            return true;
        } catch {
            // An unreadable photo must not prevent the guide from being exported.
            return false;
        } finally {
            pdf.restore();
        }
    }
    const first = itinerary.days[0]?.date;
    const last = itinerary.days.at(-1)?.date;
    const range = [...new Set([first, last].filter((value): value is string => Boolean(value)))]
        .map(value => dateLabel(value, longDate)).join(" – ");
    const coverCandidates: ItineraryPhoto[] = [];
    const preferred = images[0];
    if (preferred && preferred.width / preferred.height >= 1.35) coverCandidates.push(preferred);
    if (itinerary.route.some(place => /\byangshuo\b/i.test(place))) {
        const buffer = await readFile(join(process.cwd(), "public", "itinerary-covers", "yangshuo-li-river.jpg")).catch(() => null);
        if (buffer) coverCandidates.push({
            buffer, type: "jpg", width: 1400, height: 1050, location: "Rio Li, Yangshuo",
            author: "Huangdan2060", license: "CC0 1.0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
            source: "https://commons.wikimedia.org/wiki/File:Li_River_and_mountains_in_Yangshuo_County,_Guilin56.jpg",
        });
    }
    for (const candidate of images.slice(1)) {
        if (candidate && candidate.width / candidate.height >= 1.3) coverCandidates.push(candidate);
    }
    pdf.addPage();
    page++;
    pdf.rect(0, 0, pdf.page.width, pdf.page.height).fill(navy);
    const heroHeight = 401;
    const cover = coverCandidates.find(photo => showPhoto(photo, 0, 0, pdf.page.width, heroHeight));
    if (!cover) {
        // Original Travel Frontiers artwork; it does not depict a specific destination.
        pdf.save().rect(0, 0, pdf.page.width, heroHeight).clip();
        pdf.rect(0, 0, pdf.page.width, heroHeight)
            .fill(pdf.linearGradient(0, 0, 0, heroHeight).stop(0, "#194658").stop(1, "#D1AB7E"));
        pdf.circle(446, 122, 54).fill("#F4CE93");
        pdf.path("M0 278 Q52 209 101 168 Q141 149 195 237 Q230 268 275 218 Q334 130 373 158 Q439 183 496 265 Q547 233 596 224 V402 H0 Z").fill("#446969");
        pdf.path("M0 297 Q77 274 116 242 Q157 215 214 277 Q248 316 283 290 Q330 249 374 268 Q416 285 456 313 Q528 273 596 249 V402 H0 Z").fill("#244955");
        pdf.path("M0 358 Q150 304 245 349 Q346 388 453 324 Q509 296 596 320 V402 H0 Z").fill("#142F42");
        pdf.restore();
        write("ILUSTRAÇÃO TRAVEL FRONTIERS", margin, heroHeight - 23, { size: 8, color: "#FFFFFF" });
    }
    pdf.rect(0, heroHeight, pdf.page.width, 3).fill("#E3AC54");
    const brandTop = heroHeight + 13;
    pdf.image(logoImage, margin, brandTop, { fit: [60, 53], align: "center", valign: "center" });
    write("TRAVEL FRONTIERS", margin + 69, brandTop + 17, { size: 13, bold: true, color: "#FFFFFF" });
    write("ABRIR ÍNDICE", margin+width-115, brandTop+17, { size: 10, bold:true, color:"#F4D191", width:115, align:"right" });
    pdf.goTo(margin+width-115,brandTop+8,115,28,"indice");
    write("GUIA DE VIAGEM", margin, brandTop + 63, { size: 10, bold: true, color: "#F4D191" });
    const title = itinerary.title.toLocaleUpperCase("pt-PT");
    const titleSize = measure(title, 35, width, true) <= 95 ? 35 : measure(title, 28, width, true) <= 110 ? 28 : 23;
    const titleEnd = write(title, margin, brandTop + 81, { size: titleSize, bold: true, color: "#FFFFFF" });
    pdf.rect(margin, titleEnd + 10, 78, 3).fill("#F4C05D");
    const datesEnd = write(range, margin, titleEnd + 24, { size: 13, bold: true, color: "#FFFFFF" });
    const durationEnd = write(itinerary.days.length + " dias", margin, datesEnd + 6, { color: "#F4D191", bold: true });
    const route = [...new Set(routePlan.map(stop => stop.label))].join("  ·  ");
    const routeOnCover = Boolean(route && durationEnd + 12 + measure(route,11,width) <= bottom);
    const routeEnd = routeOnCover ? write(route, margin, durationEnd + 12, { size: 11, color: "#FFFFFF" }) : durationEnd;
    const introTop = routeEnd + 13;
    if (measure(itinerary.introduction, 11, width) + introTop <= bottom && (routeOnCover || !route)) {
        write(itinerary.introduction, margin, introTop, { size: 11, color: "#FFFFFF" });
    } else {
        addPage("APRESENTAÇÃO");
        heading("A tua viagem", itinerary.introduction);
        if (!routeOnCover && route) { fit(measure(route,11,width)+10); write(route,margin,y,{color:muted}); }
    }

    addPage("CIRCUITO");
    heading("A viagem num relance");
    const { hotels, transfers } = guideSections(itinerary, stays, transitDates);
    if(mapStops.length) {
        fit(itineraryRouteMapHeight);
        y+=drawItineraryRouteMap(pdf,mapStops,{x:margin,y,width});
        // Repeat only a geographically dense part of a larger route at a useful scale.
        const cluster=mapStops.map(s=>mapStops.filter(t=>Math.abs(s.geo.lat-t.geo.lat)<0.85&&Math.abs(s.geo.lon-t.geo.lon)<0.85))
            .sort((a,b)=>b.length-a.length)[0];
        if(new Set(cluster.map(p=>p.label)).size>=3&&cluster.length<mapStops.length&&mapStops.length>=5&&mapStops.some(m=>Math.abs(m.geo.lon-cluster[0].geo.lon)>2.5||Math.abs(m.geo.lat-cluster[0].geo.lat)>2.5)){
            addPage("CIRCUITO");
            heading("Em detalhe · "+cluster[0].label.slice(0,32));
            drawItineraryRouteMap(pdf,cluster.map((s,i)=>({...s,gap:Boolean(s.gap||i&&mapStops.indexOf(s)!==mapStops.indexOf(cluster[i-1])+1)})),{x:margin,y,width});
        }
        addPage("CIRCUITO");
    }
    pdf.addNamedDestination("indice","Fit");
    heading("Etapas da viagem","Escolhe um dia para abrir o programa. Usa o índice no rodapé para voltar.");
    if(mapStops.length>12){
        for(const [i,stop] of mapStops.slice(12).entries()){
            fit(20);y=write((13+i)+". "+stop.label,margin,y,{size:10})+4;
        }
    }
    if(routePlan.some(l=>!l.date))y=write("Locais sem etapa associada · "+routePlan.filter(l=>!l.date).map(l=>l.label).join(" · "),margin,y,{size:10,color:muted})+8;
    if(missing.length) y=write("Sem posição confirmada no mapa · "+[...new Set(missing)].join(" · "),margin,y,{color:orange})+12;
    if(!mapStops.length)y=write("Consulta as ligações em cada dia para localizar as visitas.",margin,y)+10;
    for(const d of itinerary.days){
        const title=d.title;
        const height=measure(title,10.5,width-106,true)+10;
        fit(height+1);
        pdf.rect(margin,y,width,height).fill(d.number%2?"#EFF5F4":"#FFFFFF");
        write(String(d.number).padStart(2,"0")+"   "+dateLabel(d.date),margin+8,y+5,{size:10,color:orange,bold:true,width:86});
        write(title,margin+94,y+5,{size:10.5,width:width-106,bold:true});
        pdf.goTo(margin,y,width,height,"dia"+d.number);
        y+=height;
    }
    y+=12;
    if (stays.length) {
        fit(65+hotels.length*74);
        heading("Onde vais ficar", "Alojamentos identificados no documento da viagem.");
        for (const stay of hotels) {
            const { nights } = stay;
            card("ALOJAMENTO", stay.nome, ["Entrada " + dateLabel(stay.entrada), "Saída " + dateLabel(stay.saida),
                nights > 0 ? nights + (nights === 1 ? " noite" : " noites") : ""].filter(Boolean).join("  ·  "), "#FFFFFF", "hotel",true);
        }
    }

    if(transfers.some(d=>d.transports?.length)){
        y+=10; fit(94);
        heading("Transportes","Horas locais. Confirma os serviços indicados como sugestão ou por confirmar.");
        for(const day of transfers) for(const t of day.transports??[]){
            const detail=[t.departure,t.arrival,t.duration,states[t.status??"suggested"]].filter(Boolean).join("  ·  ");
            const h=12+measure(t.route,10,410,true)+measure(detail,9,410);
            fit(h+3);
            pdf.rect(margin,y,width,h).fill(teal);
            write(dateLabel(day.date),margin+10,y+6,{size:10,color:orange,width:68,bold:true});
            const tY=write(t.route,margin+84,y+5,{size:10,bold:true,width:410});
            write(detail,margin+84,tY+1,{size:9,width:410});
            pdf.goTo(margin,y,width,h,"dia"+day.number);
            y+=h+3;
        }
    }

    for (const [index, day] of itinerary.days.entries()) {
        addPage("DIA " + day.number, sand);
        pdf.addNamedDestination("dia"+day.number,"Fit");
        const titleWidth = width - 69;
        pdf.roundedRect(margin, y, 54, 48, 10).fill("#A54413");
        write(String(day.number).padStart(2, "0"), margin, y + 12,
            { size: 21, bold: true, color: "#FFFFFF", width: 54, align: "center" });
        const placeTop = write(datePT(day.date), margin + 69, y, { size: 10, bold: true, color: muted, width: titleWidth }) + 3;
        y = Math.max(y + 48, write(day.base, margin + 69, placeTop, { size: 22, bold: true, width: titleWidth })) + 10;
        y = write(day.title, margin, y, { size: 16, bold: true }) + 8;
        if(day.overview)y=write(day.overview,margin,y,{color:orange,size:10,bold:true})+6;
        if (day.highlight) y = write(day.highlight, margin, y, { color: muted,size:10 }) + 7;
        const hotel=stays.find(h=>h.entrada<=day.date&&h.saida>day.date);
        if(hotel||day.tickets){
            if(hotel)write("Rotas até ao alojamento",margin,y,{link:mapLink(hotel.nome.replace(/ \(por confirmar\)$/i,""),"",true),color:"#146568",width:215,size:9,bold:true});
            if(day.tickets)write("Bilhetes e reservas",margin+235,y,{link:day.tickets,color:"#146568",width:215,size:9,bold:true});
            y+=17;
        }
        if (day.date) for (const stay of hotels) {
            if (stay.entrada === day.date) card("HOTEL · CHECK-IN", stay.nome, "", "#FFFFFF", "hotel", true);
            if (stay.saida === day.date) card("HOTEL · CHECK-OUT", stay.nome, "", "#FFFFFF", "hotel", true);
        }
        for (const segment of day.transports ?? []) {
            const cue = transportCue(segment.route);
            const color=segment.status==="confirmed"?"#E2F3E9":segment.status==="planned"?"#FFF0D8":teal;
            card(cue === "flight" ? "VOO" : "TRANSPORTE", segment.route, transportDetails(segment).replaceAll("\n","  ·  "), color, cue, true);
            if(segment.bookingUrl){fit(18);y=write("Consultar operador",margin,y,{link:segment.bookingUrl,size:9,color:"#146568"})+5;}
        }
        const nearbyPhoto = images.slice(1, index + 2).findLast((item, photoIndex) =>
            item && itinerary.days[photoIndex].base === day.base);
        const picture = photoQueries ? images[index + 1] : images[index + 1] ?? nearbyPhoto;
        if (picture && !usedPhotos.has(picture.source)) {
            const photoHeight = day.morning.length+day.afternoon.length+day.evening.length>=5?104:140;
            fit(photoHeight + 42);
            pdf.roundedRect(margin, y, width, photoHeight, 8).fill("#EEE8DB");
            showPhoto(picture, margin, y, width, photoHeight);
            y = write(picture.location + " · Ver fotografia", margin, y + photoHeight + 5,
                { size: 8, color: "#174C73", align: "right", link: picture.source }) + 9;
        }
        for (const [label, items] of [["MANHÃ", day.morning], ["TARDE", day.afternoon], ["NOITE", day.evening],
            ["ALTERNATIVAS", day.alternatives]] as const) {
            if (!items.length) continue;
            for (const [itemIndex, item] of items.entries()) {
                const [name, ...rest] = item.split(" — ");
                const description = rest.join(" — ");
                const col = width - 70;
                const combined = description ? name + "  " + description : name;
                const itemHeight = measure(combined, 9.8, col, true);
                fit(itemHeight + 8);
                if (itemIndex === 0) write(label, margin, y, { size: 8, bold: true, color: orange, width: 68 });
                const startY=y;
                const loc=placeName(name);
                if(description){
                    pdf.font(face(name,true)).fontSize(9.8).fillColor("#12595D")
                        .text(pdfText(name)+"  ",margin+70,y,{width:col,lineGap:1.5,continued:true});
                    pdf.font(face(description)).fillColor(navy).text(pdfText(description),{continued:false});
                    y=pdf.y;
                }else y=write(name,margin+70,y,{width:col,size:9.8,color:"#12595D"});
                if(loc&&usefulPin(loc)&&label!=="ALTERNATIVAS")pdf.link(margin+70,startY,col,Math.max(10,y-startY),mapLink(loc,day.base));
                y += 4;
            }
        }
        const meals = [["ALMOÇO", day.lunch], ["JANTAR", day.dinner]].flatMap(([label, meal]) =>
            typeof meal === "object" && meal ? [{ label: String(label), meal }] : []);
        if (meals.length) {
            const column = meals.length === 2 ? (width - 12) / 2 : width;
            const mealDetails = (meal: NonNullable<typeof day.lunch>) => [meal.porque, meal.morada, meal.preco].filter(Boolean).join(" · ");
            const height = Math.max(...meals.map(({ meal }) => 48 + measure(meal.nome, 11, column - 28, true)
                + measure(mealDetails(meal), 10, column - 28)));
            const tail=day.logistics?measure(day.logistics,10,width-28)+45:0;
            fit(height+14+(height+tail<bottom-85?tail:0));
            for (const [mealIndex, { label, meal }] of meals.entries()) {
                const x = margin + mealIndex * (column + 12);
                const opts = { width: column - 28 };
                pdf.roundedRect(x, y, column, height, 9).fillAndStroke("#FFFFFF", "#D7E2E5");
                const nameTop = write(label, x + 14, y + 11, { ...opts, size: 9, bold: true, color: orange }) + 3;
                const detailsTop = write(meal.nome, x + 14, nameTop, { ...opts, bold: true }) + 3;
                const linkTop = write(mealDetails(meal), x + 14, detailsTop, { ...opts, size: 10, color: muted }) + 4;
                if (meal.maps && !genericMeal(meal.nome)) write("Pesquisar no mapa", x + 14, linkTop, { ...opts, size: 10, color: "#174C73", link: meal.maps });
            }
            y += height + 8;
        }
        if (day.logistics) {
            const height = measure(day.logistics, 10, width - 28) + 33;
            fit(height);
            pdf.roundedRect(margin, y, width, height, 9).fill(teal);
            const top = write("LOGÍSTICA", margin + 14, y + 10, { size: 9, bold: true, color: orange }) + 3;
            y = write(day.logistics, margin + 14, top, { size: 10, width: width - 28 });
        }
    }

    if (itinerary.tips.length || usedPhotos.size || itinerary.support) {
        addPage("INFORMAÇÕES PRÁTICAS");
        if (itinerary.tips.length) {
            heading("Antes de partir");
            let previousTopic="";
            for (const tip of [...itinerary.tips].sort((a,b)=>topic(a)-topic(b))) {
                const category=categories[topic(tip)]??"Outras dicas";
                if(category!==previousTopic){
                    fit(measure(tip,11,width-14)+42);
                    y=write(category,margin,y,{bold:true,size:12,color:orange})+6;
                    previousTopic=category;
                }
                fit(measure(tip, 11, width - 14) + 12);
                write("•", margin, y, { size: 11, color: orange });
                y = write(tip, margin + 14, y, { width: width - 14 }) + 11;
            }
        }
        if(itinerary.support)card("CONTACTOS","Apoio em viagem",itinerary.support,teal);
        if (usedPhotos.size) {
            fit(75);
            heading("Créditos das fotografias");
            for (const photo of usedPhotos.values()) {
                const credit = [photo.location, photo.author].filter(Boolean).join(" · ");
                fit(measure(credit, 10, width) + 30);
                y = write(credit, margin, y, { size: 10, color: muted, link: photo.source }) + 2;
                y = write(photo.license, margin, y, { size: 9, color: "#174C73", link: photo.licenseUrl }) + 9;
            }
        }
    }
    pdf.end();
    return result;
}
