import { cartography } from "./itinerary-cartography";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import type { ItineraryPhoto } from "./itinerary-images";
import type { Itinerary } from "./itinerary-word";

import { dayActivities, categories, datePT, genericMeal, mapLink, usefulPin, placeName, mapLegs, states, topic, guideSections, transportDetails, type Stay } from "./itinerary-guide";
import { resolveItineraryStops } from "./itinerary-destinations";
import { drawCityMap, drawItineraryRouteMap, itineraryRouteMapHeight, mapMarkers } from "./itinerary-route-map";

const navy = "#102E32";
const gold = "#F5C475";
const muted = "#456071";
const orange = "#9C410D";
const sand = "#FCFAF5";
const teal = "#E5F1EF";
const margin = 42;
const width = 511;
const bottom = 785;
export async function createItineraryPdf(
    itinerary: Itinerary, images: (ItineraryPhoto | null)[], logo: Buffer,
    stays: Stay[], transitDates: string[], _photoQueries?: string[], mapCoordinates?: string, locale="pt-PT", T:(s:string)=>string=s=>s, original=itinerary,
) {
    const shortDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
    const longDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

    function dateLabel(value: string, format = shortDate) {
        return value ? format.format(new Date(value + "T00:00:00Z")) : "";
    }

    const routePlan=mapLegs(original,stays);
    const missing:string[]=[];
    const resolved=resolveItineraryStops(routePlan.map(l=>l.label),mapCoordinates,missing);
    const located=routePlan.filter(leg=>!missing.includes(leg.label));
    const dated=routePlan.some(leg=>leg.date);
    const mapStops=mapMarkers(resolved.map((stop,i)=>({
        ...stop,...located[i],gap:stop.gap||(dated&&!located[i]?.date)
    })));
    const pdf = new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false,
        info: { Title: itinerary.title, Author: "Travel Frontiers" } });
    const cjk=/[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/u;
    if(["zh","ja","ko"].includes(locale)||cjk.test(JSON.stringify(itinerary)+JSON.stringify(stays)+images.map(i=>i?.author??"").join(""))){
        pdf.registerFont("CJK",await readFile(join(process.cwd(),"node_modules","@docx-editor.dev","fonts-cjk","assets","NotoSansCJKjp-Regular.otf")));
    }
    const fonts=join(process.cwd(),"node_modules","@fontsource");
    const [regular,strong,display]=await Promise.all([
        readFile(join(fonts,"dm-sans/files/dm-sans-latin-400-normal.woff")),
        readFile(join(fonts,"dm-sans/files/dm-sans-latin-700-normal.woff")),
        readFile(join(fonts,"lora/files/lora-latin-600-normal.woff")),
    ]);
    pdf.registerFont("Body",regular).registerFont("Strong",strong).registerFont("Display",display);
    const face=(value:string,bold=false,serif=false)=>cjk.test(value)?"CJK":serif?"Display":bold?"Strong":"Body";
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
        size?: number; serif?: boolean; bold?: boolean; color?: string; width?: number; link?: string; align?: "left" | "right" | "center";
    } = {}) => {
        pdf.font(face(value,options.bold,options.serif)).fontSize(options.size ?? 11).fillColor(options.color ?? navy);
        const layout = { width: options.width ?? width, lineGap: 0.6, link: options.link, align: options.align };
        pdf.text(pdfText(value), x, top, layout);
        return pdf.y;
    };
    function measure(value: string, size: number, textWidth: number, bold = false,serif=false) {
        return pdf.font(face(value,bold,serif)).fontSize(size)
            .heightOfString(pdfText(value), { width: textWidth, lineGap: 0.6 });
    }
    const hasBookings=Boolean(stays.length||itinerary.days.some(d=>d.transports?.length));
    let activeDay=0;
    function jump(text:string,to:string,x:number,top:number,w:number,primary=false){
        pdf.roundedRect(x,top,w,28,14).fill(primary?gold:"#E3EFEB");
        const natural=pdf.font(face(text,true)).fontSize(9.5).widthOfString(text);
        const size=Math.max(6,Math.min(9.5,9.5*(w-6)/Math.max(1,natural)));
        write(text,x,top+7+(9.5-size)/2,{width:w,align:"center",bold:true,color:navy,size});
        pdf.goTo(x,top,w,28,to);
    }
    function addPage(label:string,background="#FFFFFF",hero=false) {
        pdf.addPage();
        page++;
        section=label;
        pdf.rect(0,0,pdf.page.width,pdf.page.height).fill(background);
        if(!hero){
            pdf.image(logoImage,margin,15,{fit:[35,30]});
            write("TRAVEL FRONTIERS",margin+43,23,{size:10,bold:true,width:175});
            write(label,250,23,{size:9,color:orange,bold:true,width:303,align:"right"});
            pdf.moveTo(margin,54).lineTo(margin+width,54).strokeColor("#D4DFD9").stroke();
            pdf.goTo(margin,12,175,35,"capa");
        }
        jump(T("Mapa"),"mapa",margin,797,58);
        jump(T("Dias"),"indice",106,797,55,true);
        if(hasBookings)jump(T("Reservas"),"reservas",167,797,73);
        jump(T("Guia"),"guia",hasBookings?246:167,797,52);
        if(activeDay>1)jump("‹  "+T("Dia")+" "+(activeDay-1),"dia"+(activeDay-1),342,797,72);
        if(activeDay&&activeDay<itinerary.days.length)jump(T("Dia")+" "+(activeDay+1)+"  ›","dia"+(activeDay+1),420,797,72);
        write(String(page).padStart(2,"0"),505,804,{size:10,color:muted,width:46,align:"right"});
        y=70;
    }
    function fit(height: number) {
        if (y + height > bottom) addPage(section);
    }
    function heading(title: string, subtitle?: string) {
        y = write(title, margin, y, { size: 23, serif: true }) + 8;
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
            const scale=Math.max(w/item.width,h/item.height);
            const iw=item.width*scale,ih=item.height*scale;
            // Keep space above the subject in panoramic headers.
            const offset=w/h>2.15?0.1:0.5;
            pdf.image(source,x+(w-iw)/2,top+(h-ih)*offset,{width:iw,height:ih});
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
    if (preferred) coverCandidates.push(preferred);
    if (!preferred && itinerary.route.some(place => /\byangshuo\b/i.test(place))) {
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
    // Keep the images embedded once, even when reused by the visual index.
    function landscape(x:number,t:number,w:number,h:number,i:number){
        pdf.save().rect(x,t,w,h).clip().translate(x,t).scale(w/600,h/400);
        const colors=["#448281","#CF734F","#3E6280","#8C6D56"];
        pdf.rect(0,0,600,400).fill(colors[i%4]);
        pdf.circle(420-i%3*96,120,59).fill(gold);
        pdf.path("M0 278 Q52 209 101 168 Q141 149 195 237 Q230 268 275 218 Q334 130 373 158 Q439 183 496 265 Q547 233 600 224 V402 H0 Z").fill("#25565C");
        pdf.path("M0 326 Q130 247 232 312 Q355 355 445 257 Q525 217 600 298 V400 H0 Z").fill(navy);
        pdf.restore();
    }
    function shade(x:number,t:number,w:number,h:number,opacity:number){
        pdf.save().rect(x,t,w,h).fill(pdf.linearGradient(0,t,0,t+h).stop(0,navy,0).stop(1,navy,opacity)).restore();
    }
    const fitType=(text:string,available:number,height:number,size:number)=>{
        while(size>10&&measure(text,size,available,false,true)>height)size--;
        return size;
    };
    pdf.addPage();
    page++;
    pdf.addNamedDestination("capa","Fit");
    pdf.outline.addItem(T("Início"));
    pdf.rect(0,0,pdf.page.width,pdf.page.height).fill(navy);
    const heroHeight=564;
    const cover=coverCandidates.find(photo=>showPhoto(photo,0,0,pdf.page.width,heroHeight));
    if(!cover)landscape(0,0,pdf.page.width,heroHeight,0);
    shade(0,210,pdf.page.width,heroHeight-210,1);
    pdf.roundedRect(margin,30,187,45,22).fill("#FFFFFF");
    pdf.image(logoImage,margin+12,36,{fit:[39,33]});
    write("TRAVEL FRONTIERS",margin+58,45,{size:10.5,bold:true,width:128});
    const reference=itinerary.title.match(/\s*·\s*([A-Z]{2,6}-\d{4,})\s*$/)?.[1];
    const title=(reference?itinerary.title.split("·").slice(0,-1).join("·").trim():itinerary.title)||itinerary.title;
    const titleSize=fitType(title,width,161,46);
    const titleTop=560-measure(title,titleSize,width,false,true);
    write(T("GUIA DE VIAGEM")+"     /     "+itinerary.days.length+(itinerary.days.length===1?" "+T("DIA"):" "+T("DIAS")),margin,titleTop-25,{size:10,bold:true,color:gold});
    write(title,margin,titleTop,{size:titleSize,serif:true,color:"#FFFFFF"});
    y=write(range,margin,574,{size:13,bold:true,color:gold})+12;
    const route=[...new Map(routePlan.map(stop=>[stop.label,stop.label+(stop.areas?.length?" ("+stop.areas.join(", ")+")":"")])).values()].join("  ·  ");
    const compact=measure(route,10,width)<=62;
    if(compact)y=write(route,margin,y,{size:10,color:"#ECF3EF"})+12;
    const intro=itinerary.introduction;
    const long=measure(intro,11,width)+y>736;
    if(!long&&intro)write(intro,margin,y,{size:11,color:"#FFFFFF"});
    jump(T("Explorar os dias")+"  ›","indice",margin,750,142,true);
    jump(T("Abrir mapa"),"mapa",195,750,105);
    if(reference)write(reference,360,756,{size:10,width:193,align:"right",color:"#C8DEDB"});
    write(T("O Mundo, as tuas fronteiras."),margin,799,{size:10,color:"#C8DEDB"});
    addPage(T("PERCURSO"));
    pdf.addNamedDestination("mapa","Fit");
    const local=mapStops.length===1;
    pdf.outline.addItem(local?T("Mapa local"):T("Mapa do circuito"));
    if(!local)heading(T("A viagem num relance"));
    const { hotels, transfers } = guideSections(itinerary, stays, transitDates);
    if(local){
        const stop=mapStops[0];
        const visits=original.days.filter(d=>!missing.length||d.base===stop.label).flatMap(d=>
            dayActivities(d).map(placeName).filter(name=>name&&usefulPin(name)).map(name=>({
                name,day:d.number,link:mapLink(name,stop.label)
            })));
        drawCityMap(pdf,stop,visits,await cartography([stop.geo],width,366),{x:margin,y,width},T);
        addPage(T("PROGRAMA"));
    }else if(mapStops.length) {
        fit(itineraryRouteMapHeight);
        y+=drawItineraryRouteMap(pdf,mapStops,{x:margin,y,width},await cartography(mapStops.map(m=>m.geo),width-26,339),T);
        // Repeat only a geographically dense part of a larger route at a useful scale.
        const cluster=mapStops.map(s=>mapStops.filter(t=>Math.abs(s.geo.lat-t.geo.lat)<1.25&&Math.abs(s.geo.lon-t.geo.lon)<1.25))
            .sort((a,b)=>b.length-a.length)[0];
        if(new Set(cluster.map(p=>p.label)).size>=3&&cluster.length<mapStops.length&&mapStops.length>=5&&mapStops.some(m=>Math.abs(m.geo.lon-cluster[0].geo.lon)>2.5||Math.abs(m.geo.lat-cluster[0].geo.lat)>2.5)){
            addPage(T("CIRCUITO"));
            heading(T("Em detalhe")+" · "+cluster[0].label.slice(0,32));
            drawItineraryRouteMap(pdf,cluster,{x:margin,y,width},await cartography(cluster.map(m=>m.geo),width-26,339),T);
        }
        addPage(T("CIRCUITO"));
    }
    if(!compact||long){
        heading(T("A tua viagem"));
        if(!compact)y=write(route,margin,y,{size:10,color:muted})+15;
        if(long){fit(measure(intro,11,width)+10);y=write(intro,margin,y,{size:11})+16;}
        fit(160);
    }
    pdf.addNamedDestination("indice","Fit");
    pdf.outline.addItem(T("Etapas da viagem"));
    heading(T("Etapas da viagem"),T("Toca numa etapa para a abrir. Usa o botão Dias no rodapé para voltar."));
    if(mapStops.length>12){
        for(const stop of mapStops.slice(12)){
            fit(20);y=write(stop.code+". "+stop.label+(stop.excursion?" · "+T("Excursão de")+" "+stop.origin:""),margin,y,{size:10})+4;
        }
    }
    if(routePlan.some(l=>!l.date&&!l.pending))y=write(T("Locais sem etapa associada")+" · "+routePlan.filter(l=>!l.date&&!l.pending).map(l=>l.label).join(" · "),margin,y,{size:10,color:muted})+8;
    if(missing.length) y=write(T("Sem posição confirmada no mapa")+" · "+[...new Set(missing)].join(" · "),margin,y,{color:orange})+12;
    if(!mapStops.length)y=write(T("Consulta as ligações em cada dia para localizar as visitas."),margin,y)+10;
    const tileWidth=(width-12)/2;
    const gridHeight=itinerary.days.length<=4?202:144;
    for(let i=0;i<itinerary.days.length;i+=2){
        if(y+gridHeight>bottom){
            addPage(T("ETAPAS"));
            heading(T("Etapas da viagem"));
        }
        for(const [j,d] of itinerary.days.slice(i,i+2).entries()){
            const x=margin+j*(tileWidth+12);
            const photo=images[i+j+1];
            pdf.save().roundedRect(x,y,tileWidth,gridHeight,11).clip();
            if(!photo||!showPhoto(photo,x,y,tileWidth,gridHeight))landscape(x,y,tileWidth,gridHeight,i+j);
            shade(x,y+gridHeight*0.14,tileWidth,gridHeight*0.86,0.98);
            pdf.restore();
            pdf.roundedRect(x+11,y+11,102,22,11).fill("#FFFFFF");
            write(T("DIA")+" "+d.number+"   /   "+dateLabel(d.date),x+12,y+16,{size:8.5,bold:true,width:100,align:"center"});
            const size=fitType(d.title,tileWidth-28,gridHeight-53,15);
            const h=measure(d.title,size,tileWidth-28,false,true);
            write(d.title,x+14,y+gridHeight-12-h,{size,serif:true,width:tileWidth-28,color:"#FFFFFF"});
            pdf.goTo(x,y,tileWidth,gridHeight,"dia"+d.number);
        }
        y+=gridHeight+10;
    }
    if(hasBookings){
        if(y>bottom-240||stays.length&&y+65+stays.length*74>bottom)addPage(T("RESERVAS"));
        pdf.addNamedDestination("reservas","Fit");
        pdf.outline.addItem(T("Alojamentos e transportes"));
    }
    if (stays.length) {
        fit(133);
        heading(T("Onde vais ficar"), T("Alojamentos identificados no documento da viagem."));
        for (const stay of hotels) {
            const { nights } = stay;
            card(T("ALOJAMENTO"), stay.nome, [T("Entrada")+" " + dateLabel(stay.entrada), T("Saída")+" " + dateLabel(stay.saida),
                nights > 0 ? nights + (nights === 1 ? " "+T("noite") : " "+T("noites")) : ""].filter(Boolean).join("  ·  "), "#FFFFFF", "hotel",true);
        }
    }

    if(transfers.some(d=>d.transports?.length)){
        y+=10; fit(94);
        heading(T("Transportes"),T("Horas locais. Confirma os serviços indicados como sugestão ou por confirmar."));
        for(const day of transfers) for(const t of day.transports??[]){
            const detail=[t.departure,t.arrival,t.duration,T(states[t.status??"suggested"])].filter(Boolean).join("  ·  ");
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
        activeDay=day.number;
        addPage(T("DIA")+" " + day.number, sand,true);
        pdf.addNamedDestination("dia"+day.number,"Fit");
        pdf.outline.addItem(day.number+" · "+day.title);
        const picture=images[index+1];
        const density=day.morning.length+day.afternoon.length+day.evening.length+(day.transports?.length??0)*2;
        const hero=picture?(density>=8?198:density>=6?240:271):132;
        const placed=picture&&showPhoto(picture,0,0,pdf.page.width,hero);
        if(!placed)landscape(0,0,pdf.page.width,hero,index);
        shade(0,0,pdf.page.width,hero,0.93);
        pdf.roundedRect(margin,19,64,26,13).fill(gold);
        write(T("DIA")+" "+String(day.number).padStart(2,"0"),margin,25,{size:10,bold:true,width:64,align:"center"});
        const place=day.base||day.title;
        const placeSize=fitType(place,width,hero-72,29);
        const baseline=hero-measure(place,placeSize,width,false,true)-12;
        write(datePT(day.date,locale).toLocaleUpperCase(locale),margin,baseline-17,{size:9.5,bold:true,color:"#FFFFFF"});
        write(place,margin,baseline,{size:placeSize,serif:true,color:"#FFFFFF"});
        y=hero+14;
        if(placed){
            y=write(picture.location+" · "+T("Ver fotografia"),margin,y-8,{size:8,width,color:muted,align:"right",link:picture.source})+6;
        }
        if(day.base)y=write(day.title,margin,y,{size:16,bold:true})+6;
        if(day.overview)y=write(day.overview,margin,y,{color:orange,size:10,bold:true})+6;
        if (day.highlight) y = write(day.highlight, margin, y, { color: muted,size:10 }) + 7;
        const hotel=stays.find(h=>h.entrada<=day.date&&h.saida>day.date);
        if(hotel||day.tickets){
            if(hotel)write(T("Rotas até ao alojamento"),margin,y,{link:mapLink(hotel.nome.replace(/ \(por confirmar\)$/i,""),"",true),color:"#146568",width:215,size:9,bold:true});
            if(day.tickets)write(T("Bilhetes e reservas"),margin+235,y,{link:day.tickets,color:"#146568",width:215,size:9,bold:true});
            y+=17;
        }
        if (day.date) for (const stay of hotels) {
            if (stay.entrada === day.date) card("HOTEL · CHECK-IN", stay.nome, "", "#FFFFFF", "hotel", true);
            if (stay.saida === day.date) card("HOTEL · CHECK-OUT", stay.nome, "", "#FFFFFF", "hotel", true);
        }
        for (const [segmentIndex,segment] of (day.transports ?? []).entries()) {
            const cue = transportCue(original.days[index].transports?.[segmentIndex]?.route??segment.route);
            const color=segment.status==="confirmed"?"#E2F3E9":segment.status==="planned"?"#FFF0D8":teal;
            card(cue === "flight" ? T("VOO") : T("TRANSPORTE"), segment.route, transportDetails(segment,T).replaceAll("\n","  ·  "), color, cue, true);
            if(segment.bookingUrl){fit(18);y=write(T("Consultar operador"),margin,y,{link:segment.bookingUrl,size:9,color:"#146568"})+5;}
        }
        for (const [label,key] of [["MANHÃ","morning"],["TARDE","afternoon"],["NOITE","evening"],["ALTERNATIVAS","alternatives"]] as const) {
            const items=day[key];
            if (!items.length) continue;
            for (const [itemIndex, item] of items.entries()) {
                const [name, ...rest] = item.split(" — ");
                const description = rest.join(" — ");
                const loc=placeName(original.days[index][key][itemIndex]??name);
                const pin=loc&&usefulPin(loc)&&key!=="alternatives";
                const col = width - 80 - (pin?43:0);
                const combined = description ? name + "  " + description : name;
                const itemHeight = measure(combined, 10.1, col, true);
                fit(itemHeight + 8);
                if(itemIndex===0||y===70)write(T(label),margin,y+1,{size:8,bold:true,color:orange,width:65});
                pdf.circle(margin+66,y+6,2.4).fill("#D28B44");
                const startY=y;
                if(description){
                    pdf.font(face(name,true)).fontSize(10.1).fillColor("#12595D")
                        .text(pdfText(name)+"  ",margin+76,y,{width:col,lineGap:0.6,continued:true});
                    pdf.font(face(description)).fillColor(navy).text(pdfText(description),{continued:false});
                    y=pdf.y;
                }else y=write(name,margin+76,y,{width:col,size:10.1,color:"#12595D"});
                if(pin){
                    pdf.link(margin+76,startY,col,Math.max(10,y-startY),mapLink(loc,day.base));
                    write(T("Ir até lá"),margin+width-43,startY+1,{width:43,align:"right",size:8.5,color:"#12595D",bold:true});
                    pdf.link(margin+width-43,startY-3,44,21,mapLink(loc,day.base,true));
                }
                y += 6;
            }
        }
        const meals = [[T("ALMOÇO"), day.lunch], [T("JANTAR"), day.dinner]].flatMap(([label, meal]) =>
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
                if (meal.maps && !genericMeal(meal.nome)) write(T("Pesquisar no mapa"), x + 14, linkTop, { ...opts, size: 10, color: "#174C73", link: meal.maps });
            }
            y += height + 8;
        }
        if (day.logistics) {
            const height = measure(day.logistics, 10, width - 28) + 33;
            fit(height);
            pdf.roundedRect(margin, y, width, height, 9).fill(teal);
            const top = write(T("LOGÍSTICA"), margin + 14, y + 10, { size: 9, bold: true, color: orange }) + 3;
            y = write(day.logistics, margin + 14, top, { size: 10, width: width - 28 });
        }
    }

    activeDay=0;
    {
        const hasInfo=itinerary.tips.length||usedPhotos.size||itinerary.support;
        if(hasInfo){
            addPage(T("INFORMAÇÕES PRÁTICAS"));
            pdf.outline.addItem(T("Informações práticas"));
        }
        if(!hasInfo)fit(125);
        pdf.addNamedDestination("guia","Fit");
        if(!hasInfo){
            heading(T("Como usar este guia"),T("Os nomes das visitas abrem o mapa. Toca em Ir até lá para traçar o percurso. As ligações externas requerem internet."));
        }
        if (itinerary.tips.length) {
            heading(T("Antes de partir"));
            let previousTopic="";
            for (const {tip,group} of itinerary.tips.map((tip,i)=>({tip,group:topic(original.tips[i])})).sort((a,b)=>a.group-b.group)) {
                const category=categories[group]??"Outras dicas";
                if(category!==previousTopic){
                    fit(measure(tip,11,width-14)+42);
                    y=write(T(category),margin,y,{bold:true,size:12,color:orange})+6;
                    previousTopic=category;
                }
                fit(measure(tip, 11, width - 14) + 12);
                write("•", margin, y, { size: 11, color: orange });
                y = write(tip, margin + 14, y, { width: width - 14 }) + 11;
            }
        }
        if(itinerary.support)card(T("CONTACTOS"),T("Apoio em viagem"),itinerary.support,teal);
        if (usedPhotos.size) {
            fit(75);
            heading(T("Créditos das fotografias"),T("Toca no nome para abrir o original e na licença para consultar os termos. Fotografias redimensionadas e enquadradas para o guia."));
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
