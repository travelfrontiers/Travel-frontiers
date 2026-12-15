import type { Cartography } from "./itinerary-cartography";
import { drawItineraryBasemap } from "./itinerary-basemap";
import { distance, type Geo, type LocatedStop } from "./itinerary-destinations";

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number };

const navy = "#0D2334";
const muted = "#456071";
const accent = "#BC1460";
const palette:Record<string,string>={flight:"#6645A0",train:"#A64513",road:"#0C6958",boat:"#145B9C",other:"#667682"};
const modeLabel:Record<string,string>={flight:"Voo",train:"Comboio",road:"Estrada",boat:"Barco",other:"Ligação"};
type Edge={from:string;mode:string;excursion:boolean;duration?:string};
export type Marker=LocatedStop & {code:string;edges:Edge[]};

// A return to a base adds a connection, never another pin or legend entry.
export function mapMarkers(sequence:LocatedStop[]):Marker[] {
    const groups=new Map<string,Marker>();
    const labels=new Map<string,string>();
    const byPosition=new Map<string,string>();
    for(const s of [...sequence].sort((a,b)=>Number(!!a.excursion)-Number(!!b.excursion))){
        const point=s.geo.lat.toFixed(5)+","+s.geo.lon.toFixed(5);
        const key=s.label.trim().toLowerCase();
        const label=byPosition.get(point)??labels.get(key)??s.label;
        labels.set(key,label);
        byPosition.set(point,label);
    }
    const unique=(label:string)=>labels.get(label.trim().toLowerCase())??label;
    sequence=sequence.map(s=>({...s,label:unique(s.label),origin:s.origin&&unique(s.origin)}));
    for(const s of sequence){
        const m=groups.get(s.label);
        if(!m)groups.set(s.label,{...s,code:"",edges:[]});
        else if(m.excursion&&!s.excursion)Object.assign(m,s,{excursion:false,origin:undefined,pending:false});
    }
    const seen=new Set<string>();
    for(const [i,s] of sequence.entries()){
        const prev=sequence[i-1];
        const from=s.excursion&&s.origin?groups.get(s.origin):prev;
        if(!from||from.label===s.label||s.gap&&!s.pending||prev?.pending&&!s.excursion)continue;
        const excursion=Boolean(s.excursion||prev?.excursion&&prev.origin===s.label);
        const key=JSON.stringify([[from.label,s.label].sort(),excursion]);
        if(seen.has(key))continue;
        seen.add(key);
        groups.get(s.label)!.edges.push({from:from.label,mode:s.mode??"other",excursion,duration:s.duration});
    }
    let places=0,trips=0;
    const letter=(i:number):string=>(i>=26?letter(Math.floor(i/26)-1):"")+String.fromCharCode(65+i%26);
    const markers=[...groups.values()].sort((a,b)=>Number(!!a.excursion)-Number(!!b.excursion));
    for(const m of markers)m.code=m.excursion?letter(trips++):String(++places);
    return markers;
}
const radians = Math.PI / 180;
export const itineraryRouteMapHeight = 640;
const h = itineraryRouteMapHeight;

export function drawItineraryRouteMap(pdf: PDFKit.PDFDocument, stops: Marker[], box: Box, panel:Cartography|null|undefined=undefined,T:(s:string)=>string=s=>s): number {
    const { x, y, width: w } = box;
    const index=new Map(stops.map((s,i)=>[s.label,i]));
    const hasTrips=stops.some(s=>s.excursion);
    const usedModes=new Set<string>();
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
        text(T("Mapa do circuito"), x + 12, y + 13, 16, navy, w - 24, true);
        text(stops.some(s=>s.day)?T("Cada local tem um único marcador. Toca numa etapa para abrir o dia indicado."):T("Cada local tem um único marcador. As linhas mostram as ligações entre cidades."), x + 12, y + 34, 9.5, muted, w - 24);

        const plot = { x: x + 13, y: y + 57, w: w - 26, h: 339 };
        pdf.roundedRect(plot.x, plot.y, plot.w, plot.h, 6).fill("#D5EAF1");

        const points: Point[] = [];
        const labels: Array<{ x: number; y: number; w: number; h: number }> = [];
        if(panel){
            pdf.save().roundedRect(plot.x, plot.y, plot.w, plot.h, 6).clip();
            pdf.image(panel.image,plot.x,plot.y,{width:plot.w,height:plot.h});
            pdf.restore();
            points.push(...panel.points.map(p=>({x:p.x+plot.x,y:p.y+plot.y})));
        }else{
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

        const line=(a:Point,b:Point,color:string,excursion:boolean)=>{
            pdf.save().lineCap("round").lineWidth(excursion?2.8:2.1).strokeColor(color);
            if(excursion)pdf.dash(1.5,{space:4});
            pdf.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke().restore();
        };
        const badge=(p:Point,stop:Marker,r:number)=>{
            const color=stop.excursion?accent:navy;
            pdf.save().lineWidth(1.1);
            if(stop.excursion){
                const k=r*1.24;
                pdf.moveTo(p.x,p.y-k).lineTo(p.x+k,p.y).lineTo(p.x,p.y+k).lineTo(p.x-k,p.y).closePath().fillAndStroke(color,"#FFFFFF");
            }else pdf.circle(p.x,p.y,r).fillAndStroke(color,"#FFFFFF");
            pdf.restore();
            const size=stop.code.length>2?7.5:9.2;
            const tw=pdf.font("Helvetica-Bold").fontSize(size).widthOfString(stop.code);
            text(stop.code,p.x-tw/2,p.y-size*0.43,size,"#FFFFFF",tw+2,true);
            if(stop.day)pdf.goTo(p.x-r,p.y-r,2*r,2*r,"dia"+stop.day);
        };
        stops.forEach((stop,i)=>{
            for(const edge of stop.edges){
                const source=index.get(edge.from);
                if(source===undefined)continue;
                if(!edge.excursion)usedModes.add(edge.mode);
                line(points[source],points[i],edge.excursion?accent:palette[edge.mode]??palette.other,edge.excursion);
            }
        });
        let left=x+17;
        const labelsForKey=[...Object.keys(palette).filter(k=>usedModes.has(k)),...(hasTrips?["trip"]:[])];
        for(const key of labelsForKey){
            const color=key==="trip"?accent:palette[key];
            const name=key==="trip"?T("Excursão"):T(modeLabel[key]);
            const ty=y+412;
            line({x:left,y:ty},{x:left+15,y:ty},color,key==="trip");
            text(name,left+20,ty-4,9,navy,56,true);
            left+=Math.min(96,(w-32)/labelsForKey.length);
        }
        if(!labelsForKey.length)text(T("Localizações aproximadas"),left,y+408,9,muted,200);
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
                    if (dots.every(d => Math.hypot(d.x - test.x, d.y - test.y) >= 27) && points.every((q,j)=>i===j||Math.hypot(q.x-test.x,q.y-test.y)>=13)) { at = test; break; }
                }
                if (at !== p) {
                    pdf.strokeColor(muted).lineWidth(0.7).moveTo(p.x, p.y).lineTo(at.x, at.y).stroke();
                    pdf.circle(p.x, p.y, 2.2).fill(stops[i].excursion?accent:navy);
                }
            }
            dots.push(at);
            badge(at,stops[i],10);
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
                text(name, place.x + 4, place.y + 3, size, stops[i].excursion?accent:navy, tw + 1, true);
                if(stops[i].day)pdf.goTo(place.x,place.y,place.w,place.h,"dia"+stops[i].day);
            }
        }

        const cell=(w-28)/2;
        pdf.moveTo(x+14,y+427).lineTo(x+w-14,y+427).lineWidth(0.6).strokeColor("#CBDDD8").stroke();
        const list=stops.slice(0,12);
        const rows=Math.ceil(list.length/2);
        const step=Math.min(43,174/Math.max(1,rows));
        for(const [i,stop] of list.entries()){
            const tx=x+15+(i%2)*cell,ty=y+434+step*Math.floor(i/2);
            badge({x:tx+9,y:ty+11},stop,8.5);
            const edge=stop.edges[0];
            const from=edge&&index.get(edge.from);
            const km=from===undefined?0:Math.round(distance(stops[from].geo,stop.geo));
            const origin=stop.excursion&&stop.origin?T("De")+" "+stop.origin:i>0&&edge?T("De")+" "+edge.from:"";
            const ride=stop.excursion&&edge&&edge.mode!=="other"?T(modeLabel[edge.mode]):"";
            const length=edge?.duration&&edge.duration.length<14?edge.duration:km?"~"+km+" km":"";
            const details=[origin,ride,stop.pending?T("Data a definir"):stop.areas?.join(" · ")||length].filter(Boolean).join(" · ");
            text(stop.label,tx+25,ty+1,10.5,stop.excursion?accent:navy,cell-(stop.day?82:34),true);
            if(stop.day)text(T("Dia")+" "+stop.day,tx+cell-54,ty+2,9,muted,42,true);
            if(details)text(details,tx+25,ty+14,8.9,muted,cell-34);
            if(stop.day)pdf.goTo(tx+21,ty,cell-27,26,"dia"+stop.day);
        }
        text(hasTrips?T("Círculo numerado · circuito     Losango com letra · excursão     Distâncias em linha reta"):T("Distâncias em linha reta · localizações aproximadas"),
            x+14,y+613,9,muted,w-28);
        text(panel?"OpenFreeMap © OpenMapTiles Data from OpenStreetMap · GeoNames (CC BY 4.0)":"Base: Natural Earth · Localizações: GeoNames (CC BY 4.0) e coordenadas do roteiro",
            x + 14, y + 627, 8, muted, w - 28);
        pdf.link(x + 14, y + 627, w - 28, 12, panel?"https://www.openstreetmap.org/copyright":"https://www.geonames.org/export/");
    } finally {
        pdf.restore();
        pdf.x = original.x;
        pdf.y = original.y;
    }
    return h;
}

type Visit={name:string;day:number;link:string};
const clean=(v:string)=>v.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\d]+/gu," ").trim();

export function localVisits(city:string,visits:Visit[],panel:Cartography|null){
    const base=clean(city);
    const key=(name:string)=>clean(name).replace(new RegExp(" (?:d[aeo] )?"+base+"$"),"");
    const seen=new Set<string>([base,""]);
    const matches=new Map<string,Point[]>();
    for(const f of panel?.labels??[]){
        if(!/^(?:poi:(?!bus|tram_stop|subway|station)|transportation_name|park)/.test(f.kind))continue;
        const id=key(f.name);
        if(id.length<4&&!/[\u3000-\u9fff]/u.test(id))continue;
        const list=matches.get(id)??[];
        list.push(f);
        matches.set(id,list);
    }
    const selected=visits.filter(v=>{
        const id=key(v.name);
        if(seen.has(id))return false;
        seen.add(id);
        return true;
    }).map((v,index)=>{
        const list=matches.get(key(v.name))??[];
        const point=panel&&list.length&&list.every(p=>Math.hypot(p.x-list[0].x,p.y-list[0].y)*panel.metresPerPoint<=100)?list[0]:undefined;
        return {...v,index,point};
    });
    // Prefer identifiable places for the compact index, then restore the day's order.
    return selected.sort((a,b)=>Number(!!b.point)-Number(!!a.point)).slice(0,8).sort((a,b)=>a.index-b.index);
}

export function drawCityMap(pdf:PDFKit.PDFDocument,stop:Marker,visits:Visit[],panel:Cartography|null,box:Box,T:(s:string)=>string=s=>s){
    const {x,y,width:w}=box;
    const items=localVisits(stop.label,visits,panel);
    const text=(s:string,left:number,top:number,size:number,width:number,color=navy,font="Strong")=>{
        pdf.font(/[\u3000-\u9fff\uac00-\ud7af]/u.test(s)?"CJK":font).fontSize(size).fillColor(color);
        pdf.text(s,left,top,{width,height:size*1.6,ellipsis:true,lineBreak:true});
    };
    const pill=(name:string,left:number,top:number,width:number,color:string)=>{
        pdf.roundedRect(left,top,width,27,13.5).fill(color);
        text(name,left+13,top+7,9,width-19);
    };
    const mapURL="https://www.google.com/maps/search/?api=1&query="+stop.geo.lat+","+stop.geo.lon;
    text(stop.label,x,y,23,w-147,navy,"Display");
    pill(T("Abrir no Google Maps")+"  ›",x+w-132,y+2,132,"#F5C475");
    pdf.link(x+w-132,y+2,132,27,mapURL);
    const top=y+44,height=366;
    const badges=new Map<number,number>();
    if(panel){
        pdf.save().roundedRect(x,top,w,height,10).clip();
        pdf.image(panel.image,x,top,{width:w,height});
        pdf.restore();
        pdf.roundedRect(x+10,top+height-31,78,22,6).fill("#FFFFFF");
        const length=200/panel.metresPerPoint;
        pdf.lineWidth(1.3).strokeColor(navy).moveTo(x+21,top+height-19).lineTo(x+21,top+height-15)
            .lineTo(x+21+length,top+height-15).lineTo(x+21+length,top+height-19).stroke();
        text("200 m",x+34,top+height-29,8,36);
        pdf.circle(x+w-23,top+24,14).fill("#FFFFFF");
        text("N",x+w-26.2,top+12,8.5,15);
        pdf.path("M"+(x+w-23)+" "+(top+23)+" l4 10 l-4 -2 l-4 2 Z").fill(navy);
        const occupied=[{x:0,y:height-39,w:95,h:39},{x:w-43,y:0,w:43,h:46}];
        const free=(a:typeof occupied[number],gap=0)=>a.x>1&&a.y>1&&a.x+a.w<w-1&&a.y+a.h<height-1&&
            !occupied.some(b=>a.x<b.x+b.w+gap&&b.x<a.x+a.w+gap&&a.y<b.y+b.h+gap&&b.y<a.y+a.h+gap);
        for(const v of items){
            const p=v.point;
            if(!p)continue;
            const candidate=[0,24,44,66].flatMap(radius=>Array.from({length:12},(_,i)=>({
                x:p.x+radius*Math.cos(i*Math.PI/6)-11,y:p.y+radius*Math.sin(i*Math.PI/6)-11,w:22,h:22,
            }))).find(b=>free(b)&&items.every(t=>!t.point||t===v||Math.hypot(t.point.x-b.x-11,t.point.y-b.y-11)>10));
            if(!candidate)continue;
            occupied.push(candidate);
            const bx=x+candidate.x+11,by=top+candidate.y+11;
            const num=badges.size+1;
            badges.set(v.index,num);
            pdf.lineWidth(1.1).strokeColor(navy).moveTo(x+p.x,top+p.y).lineTo(bx,by).stroke();
            pdf.circle(x+p.x,top+p.y,2).fill(navy);
            pdf.circle(bx,by,10).lineWidth(1.4).fillAndStroke(navy,"#FFFFFF");
            text(String(num),bx-3,by-6.4,10,12,"#FFFFFF");
            pdf.link(bx-11,by-11,22,22,v.link);
        }
        const used=new Set([clean(stop.label),...items.map(v=>clean(v.name))]);
        const context=panel.labels.filter(f=>/^(waterway|place:neighbourhood|place:suburb|transportation_name)$/.test(f.kind)&&
            /^[\p{Script=Latin}\d .'-]+$/u.test(f.name)&&f.name.length<34)
            .sort((a,b)=>Number(a.kind==="transportation_name")-Number(b.kind==="transportation_name")||a.rank-b.rank);
        for(const f of context){
            if(occupied.length>=badges.size+14||used.has(clean(f.name)))continue;
            const water=f.kind==="waterway";
            const size=water?9:8;
            const bw=pdf.font("Strong").fontSize(size).widthOfString(f.name)+10;
            const b={x:f.x-bw/2,y:f.y-7,w:bw,h:15};
            if(!free(b,18))continue;
            occupied.push(b);
            used.add(clean(f.name));
            pdf.save().fillOpacity(0.86).roundedRect(x+b.x,top+b.y,bw,15,4).fill("#FFFFFF").restore();
            text(f.name,x+b.x+5,top+b.y+2,size,bw,water?"#116889":muted);
        }
        text("OpenFreeMap © OpenMapTiles Data from OpenStreetMap · GeoNames (CC BY 4.0)",x,top+height+6,8,w,muted,"Body");
        pdf.link(x,top+height+4,w,14,"https://www.openstreetmap.org/copyright");
    }
    const listTop=panel?top+height+30:top+10;
    text(items.length?T("Locais do roteiro"):T("Orientação"),x,listTop,17,w,navy,"Display");
    const note=!items.length?T("Abre o mapa da cidade ou escolhe um dia para consultar o programa."):badges.size?
        T("Toca num número ou num nome para abrir o local.")+(badges.size<items.length?" "+T("A lupa indica uma pesquisa por nome."):" "+T("Toca no dia para abrir o programa.")):
        T("Toca num nome para procurar o local no Google Maps ou no dia para abrir o programa.");
    text(note,x,listTop+28,10,w,muted,"Body");
    const cell=(w-14)/2,step=panel?46:72;
    for(const [i,v] of items.entries()){
        const left=x+i%2*(cell+14),row=listTop+53+Math.floor(i/2)*step;
        const num=badges.get(v.index);
        pdf.roundedRect(left,row,cell,step-6,7).fill("#EEF5F2");
        const bx=left+20,by=row+(step-6)/2;
        if(num){
            pdf.circle(bx,by,10).fill(navy);
            text(String(num),bx-3,by-6.4,10,12,"#FFFFFF");
        }else{
            pdf.circle(bx-2,by-2,5).lineWidth(1.5).stroke("#146568");
            pdf.moveTo(bx+2,by+2).lineTo(bx+6,by+6).stroke();
        }
        text(v.name,left+37,by-7,10.5,cell-93);
        text(T("Dia")+" "+v.day+"  ›",left+cell-47,by-6,9,46,"#146568");
        pdf.link(left,row,cell-50,step-6,v.link);
        pdf.goTo(left+cell-50,row,50,step-6,"dia"+v.day);
    }
    if(!panel||!items.length){
        const nav=listTop+64+step*Math.ceil(items.length/2);
        pill(T("Ver todos os dias")+"  ›",x,nav,118,"#DEF0E8");
        pdf.goTo(x,nav,118,27,"indice");
    }
}
