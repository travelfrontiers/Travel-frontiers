import type { Itinerary, Transport } from "./itinerary-word";

export type Stay = { nome: string; entrada: string; saida: string };

// Independent generation requests can return different labels for the same excursion.
// Keep the original day text and draft intact. Only consolidate the exported overview.
export function guideRoute(route: string[]) {
    const found=new Map<string,string>();
    const result:string[]=[];
    for(const entry of route) {
        const label=entry.trim().replace(/\s+/g," ");
        if(!label)continue;
        const names=label.split(/\s*[/,]\s*/);
        const first=displayPlace(names[0]);
        const canonical=first&&names.every(s=>displayPlace(s)===first||/^(hk|hong kong)$/i.test(s)&&first==="Ilha de Lantau")?first:displayPlace(label)||label;
        const key=norm(canonical);
        if(found.has(key)&&found.get(key)!==label)continue;
        found.set(key,label);
        result.push(canonical==="Ilha de Lantau"||names.length>1?canonical:label);
    }
    return result;
}

export function guideSections(itinerary: Itinerary, stays: Stay[], transitDates: string[]) {
    const groups: { base: string; from: string; to: string; days: string[] }[] = [];
    for (const day of itinerary.days) {
        const stay = day.date && stays.find(item => day.date >= item.entrada && day.date < item.saida);
        const base = stay
            ? itinerary.days.find(item => item.date > stay.entrada && item.date < stay.saida
                && item.base && !transitDates.includes(item.date))?.base || stay.nome
            : day.base;
        const group = groups.at(-1);
        if (group && group.base === base) {
            group.to = day.date;
            group.days.push(day.title);
        } else {
            groups.push({ base, from: day.date, to: day.date, days: [day.title] });
        }
    }
    const hotels = stays.map(stay => ({
        ...stay, nights: Math.round((Date.parse(stay.saida) - Date.parse(stay.entrada)) / 86_400_000),
    }));
    const transfers = itinerary.days.filter(day => day.transports?.length || (transitDates.includes(day.date) && day.logistics));
    return { groups, hotels, transfers };
}


export function transportDetails(segment: Transport,T:(s:string)=>string=s=>s) {
    return [
        T(states[segment.status??"suggested"]),
        segment.duration && T("Duração")+" · "+segment.duration, segment.price && T("Preço")+" · "+segment.price,
        segment.departure && T("Partida")+": " + segment.departure,
        segment.arrival ? T("Chegada")+": " + segment.arrival : T("Chegada")+": "+T("a confirmar"),
        segment.tips && T("Dica")+": " + segment.tips,
    ].filter(Boolean).join("\n");
}

import type { ItineraryDraft } from "./itinerary-draft";
import type { ItineraryFacts } from "./crm-itinerary-facts";
export const periods = ["morning","afternoon","evening","alternatives"] as const;
export const periodNames = ["Manhã","Tarde","Noite","Alternativas"];
export const states = {confirmed:"Confirmado",planned:"Por confirmar",suggested:"Sugestão"};
export const modes = {flight:"Voo",train:"Comboio",boat:"Barco",road:"Estrada",other:"Ligação"};
export type Mode = keyof typeof modes;
export function mode(value:string):Mode {
    if (/\b(voo|flight|avião|aviao)\b/i.test(value)) return "flight";
    if (/\b(comboio|train|rail|tgv|ferroviári[oa]|shinkansen)\b/i.test(value)) return "train";
    if (/\b(barco|ferry|navio|lancha|balsa)\b/i.test(value)) return "boat";
    if (/\b(autocarro|bus|transfer|carro|táxi|taxi|rodoviári[oa])\b/i.test(value)) return "road";
    return "other";
}
export const norm=(value:string)=>value.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replace(/[^\p{L}\d]+/gu," ").trim();
const synonyms=[
    ["Nikko","Nikkō","Nykko"],
    ["Ilha de Lantau","Lantau","Lantau Island","Lantau (Hong Kong)","Ilha de Lantau (Hong Kong)","Lantau Island (Hong Kong)"],
    ["Shenzhen","Shenzen","Shen Zhen","深圳","Shenzhen (China)","Shenzen (China)"],
    ["Wan Chai","Wanchai","Wan Chai (Hong Kong)"],
    ["Cantão","Guangzhou","Canton","Canton (Guangzhou)"],["Macau","Macao"],["Tóquio","Tokyo"],["Quioto","Kyoto"],
    ["Lisboa","Lisbon"],["Roma","Rome"],["Londres","London"],["Singapura","Singapore"]
];
function displayPlace(label:string){return synonyms.find(names=>names.some(n=>norm(n)===norm(label)))?.[0];}
function searchNames(label:string){
    const city=label.split(/[,（(]/)[0].trim();
    return [label,city,...(synonyms.find(names=>names.some(n=>norm(n)===norm(label)||norm(n)===norm(city)))??[])];
}
export const usefulPin=(label:string)=>!genericMeal(label)&&! /^(?:regresso|check in|check out|embarque|deslocacao|transfer|viagem de|tempo livre|descanso|chegada|preparacao|saida|recolha|passeio livre|compras de ultima hora)\b/.test(norm(label));
export const placeName=(line:string)=>line.split(/\s+[—–]\s+/)[0].replace(/^\s*\d{1,2}[:h]\d{2}\s*[-–·]?\s*/,"").trim();
export const mapLink=(place:string,base="",directions=false)=>"https://www.google.com/maps/"+(directions?"dir/?api=1&destination=":"search/?api=1&query=")+encodeURIComponent([place,base].filter(Boolean).join(", "));
export const genericMeal=(value:string)=>/^(?:refeicao\b|almoco\b|jantar\b|comida a bordo|restaurante (?:na|no|nas|nos|do hotel|proximo|perto|local|da zona|a bordo)\b|a bordo|zona de restauracao|restaurante$|food court$|restaurant near\b)/i.test(norm(value));
export const datePT=(d:string,locale="pt-PT")=>new Date(d+"T12:00:00Z").toLocaleDateString(locale,{weekday:"long",day:"numeric",month:"short",timeZone:"UTC"});
export const dayActivities=(day:Itinerary["days"][number])=>[...day.morning,...day.afternoon,...day.evening];
export const categories=["Documentos","Dinheiro","Internet e aplicações","Transportes","Clima e bagagem","Saúde e assistência","Outras dicas"];
export function topic(text:string) {
    const s=norm(text);
    return [/vist[oas]|passaporte|document|entrada no|fronteira/,/dinheiro|cartao|moeda|pagamento|numerario|cambio|alipay/,/internet|aplica|esim|traducao|offline|sim local/,/comboio|voo|transporte|aeroporto|bilhete|metro|estacao/,/clima|mala|bagagem|roupa|calcado|chuva|vestuario/,/seguro|saude|emergencia|hospital|assistencia|farmacia/].findIndex(re=>re.test(s));
}
export function uniqueTips(tips:string[]) {
    const seen=new Set<string>();
    return tips.filter(tip=>{
        const text=norm(tip);
        const key=text.split(" ").filter(word=>!["a","o","e","de","as","os","da","do","para","um","uma","ou","que","utiliza","instala","verifica","confirma","verifique","confirme","instale"].includes(word)).join(" ");
        if(!text||seen.has(key))return false;
        seen.add(key);return true;
    });
}
// Older reviewed summaries may use hotel dates even when flights cross midnight.
export function flightRange(facts:ItineraryFacts) {
    const dates=Array.from(facts.resumo.matchAll(/(?:Partida|Chegada) local:\s*(\d{4}-\d\d-\d\d)\b/gi),m=>m[1])
        .filter(d=>Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d).sort();
    if(!dates.length)return null;
    const partida=facts.partida&&facts.partida<dates[0]?facts.partida:dates[0];
    const regresso=facts.regresso&&facts.regresso>dates.at(-1)!?facts.regresso:dates.at(-1)!;
    if(partida===facts.partida&&regresso===facts.regresso)return null;
    return {partida,regresso,dias_transito:[...new Set([...facts.dias_transito,...dates])].sort()};
}

export function schedule(dates:string[],facts:ItineraryFacts) {
    const services=facts.resumo.split("\n");
    return dates.map(date=>({date,noite:facts.alojamentos.find(h=>h.entrada<=date&&date<h.saida)?.nome,
        transito:facts.dias_transito.includes(date),servicos:services.filter(s=>s.includes(date)).map(s=>s.slice(0,200))}));
}

type Leg={label:string;mode:Mode;excursion:boolean;date:string;duration?:string};
// Match only known labels in physical travel order. A hotel stay anchors day trips.
export function routeLegs(plan:Itinerary,stays:Stay[]):Leg[] {
    const labels=[...new Set(guideRoute([...plan.route,...plan.days.flatMap(d=>d.excursions??[])]))];
    const names=labels.map(label=>({label,terms:[...new Set(searchNames(label).map(n=>norm(n)).filter(Boolean))]}));
    const matches=(value:string)=>{
        const s=" "+norm(value)+" ";
        return names.map(({label,terms})=>({label,index:Math.min(...terms.map(n=>s.indexOf(" "+n+" ")).filter(v=>v>=0))})).filter(a=>Number.isFinite(a.index)).sort((a,b)=>a.index-b.index||b.label.length-a.label.length)
            .filter((a,i,all)=>!i||all[i-1].index!==a.index).map(a=>a.label);
    };
    const seen=new Set<string>();
    const legs:Leg[]=[];
    const append=(label:string,date:string,excursion=false,how:Mode="other",duration?:string)=>{
        if (legs.at(-1)?.label===label) return;
        seen.add(label);legs.push({label,date,excursion,mode:how,duration});
    };
    for(const day of plan.days) {
        const stay=stays.find(h=>h.entrada<=day.date&&day.date<h.saida);
        const visit=Boolean(stay&&day.date>stay.entrada);
        const segments=day.transports??[];
        const base=matches(day.base);
        const explicit=day.excursions?.filter(s=>s.trim()&&!base.includes(s));
        const home=(visit?legs.at(-1)?.label:undefined)??(explicit?.length&&base.length===1?base[0]:undefined);
        if(home&&explicit?.length&&legs.at(-1)?.label!==home)append(home,day.date);
        const bySegment=segments.flatMap(t=>matches(t.route));
        // The transfer sequence captures intermediate stations, even when the base names only the overnight city.
        const path=bySegment.length ? [...bySegment,...base.filter(b=>!bySegment.includes(b)&&b!==legs.at(-1)?.label)] : base;
        if(visit)for(const label of matches(day.title))if(!path.includes(label)&&label!==home)path.push(label);
        for(const label of day.excursions??[])if(label.trim()&&!path.includes(label)&&label!==home)path.push(label);
        if(!path.length)path.push(...matches(day.title));
        for(const label of path) {
            const t=segments.find(v=>matches(v.route).at(-1)===label);
            if(!t&&label===home&&path.length>1)continue;
            append(label,day.date,Boolean(home&&home!==label),mode(t?.route??""),t?.duration);
        }
        if(home&&path.length&&legs.at(-1)?.label!==home)append(home,day.date,false,mode(segments.at(-1)?.route??""));
    }
    // Never discard an explicit destination or silently relocate unplaced stops.
    if(!legs.length)return guideRoute(plan.route).map(label=>({label,mode:"other",excursion:false,date:""}));
    for(const label of labels) if(!seen.has(label))legs.push({label,mode:"other",excursion:false,date:""});
    return legs;
}
// Preserve each dated movement for drawing connections. Group subareas and assign
// a single marker to each destination only after reconstructing the route.
export type MapLeg=Leg & {areas?:string[];origin?:string;day?:number;pending?:boolean};
const areasByCity:Record<string,string>={
    "Ilha de Lantau":"Hong Kong","Wan Chai":"Hong Kong","Hong Kong Island":"Hong Kong",
    "Kowloon":"Hong Kong","Tsim Sha Tsui":"Hong Kong","Futian":"Shenzhen",
};
export function mapPlace(value:string) {
    const place=value.trim().replace(/\s+/g," ");
    const city=displayPlace(place);
    if(city==="Nikko"||city==="Shenzhen"||city==="Wan Chai"||city==="Ilha de Lantau")return city;
    const district=Object.keys(areasByCity).find(name=>[name,name+", "+areasByCity[name],areasByCity[name]+", "+name,name+" ("+areasByCity[name]+")"].some(s=>norm(s)===norm(place)));
    return district??place;
}
export function mapLegs(plan:Itinerary,stays:Stay[]):MapLeg[] {
    const areaParents=new Map(Object.entries(areasByCity));
    const overrides=(plan.mapVisits??[]).filter(v=>v.base.trim()&&v.place.trim());
    for(const v of overrides) {
        if(v.kind==="local")areaParents.set(mapPlace(v.place),mapPlace(v.base));
        else areaParents.delete(mapPlace(v.place));
    }
    const canonical=new Map<string,string>();
    function place(value:string){
        const label=mapPlace(value);
        const key=norm(displayPlace(label)??label);
        if(!canonical.has(key))canonical.set(key,label);
        return canonical.get(key)!;
    }
    const route=plan.route.map(place).filter(Boolean);
    const inRegion=route.some(v=>["Hong Kong","Cantão","Shenzhen","Macau"].includes(displayPlace(v)??v));
    const days=plan.days.map(d=>{
        const activities=dayActivities(d).map(placeName);
        const names=[d.base,d.title,...(d.transports??[]).map(t=>t.route),...activities];
        const detected=new Set((d.excursions??[]).map(place).filter(Boolean));
        for(const line of names){
            const text=norm(line);
            if(/^(?:sem|nao|opcional|alternativa|cancelad[ao])\b/.test(text))continue;
            if(/\bshen ?zhen\b|\bshenzen\b|深圳/.test(text)||(inRegion&&/\bfutian\b/.test(text))) {
                if(!route.includes("Shenzhen"))route.push("Shenzhen");
                if(activities.includes(line)||line===d.title&&/excursao|day trip|ida e volta/.test(text))detected.add("Shenzhen");
            }
            if(inRegion&&/\blantau\b/.test(text)&&!route.includes("Ilha de Lantau"))route.push("Ilha de Lantau");
            const excursion=/^(?:excursão|excursao|day trip|visita de um dia|passeio de um dia)\s+(?:a|à|ao|até|para|to)\s+([\p{L}][\p{L} '-]{1,60})$/iu.exec(line.trim());
            if(excursion)detected.add(place(excursion[1]));
        }
        const base=place(d.base);
        return {...d,base,excursions:[...detected]};
    });
    const namesByCity=new Map<string,Set<string>>();
    function city(label:string){
        const name=place(label),parent=areaParents.get(name);
        if(!parent)return name;
        const key=place(parent);
        const names=namesByCity.get(key)??new Set<string>();
        names.add(name);namesByCity.set(key,names);
        return key;
    }
    for(const d of days)if(d.excursions.length&&d.base&&!route.includes(d.base)&&!/ → | a | para | via /i.test(d.base))route.push(d.base);
    const raw=routeLegs({...plan,route,days},stays);
    const legs:MapLeg[]=[];
    const dayNumbers=new Map(days.map(d=>[d.date,d.number]));
    for(const leg of raw){
        const name=city(leg.label);
        const previous=legs.at(-1);
        if(previous?.label===name||(!leg.date&&legs.some(l=>l.label===name)))continue;
        const excursion=Boolean(leg.excursion&&previous);
        legs.push({...leg,label:name,day:dayNumbers.get(leg.date),excursion,origin:excursion?previous?.origin??previous?.label:undefined});
    }
    // A documented return within one day is enough even without a hotel reservation.
    for(let i=1;i<legs.length-1;i++){
        const [before,current,after]=legs.slice(i-1,i+2);
        if(current.date&&current.date===after.date&&before.label===after.label&&!before.excursion&&!after.excursion){
            current.excursion=true;current.origin=before.label;
        }
    }
    for(const v of overrides){
        const name=city(v.place),base=city(v.base);
        if(!legs.some(l=>l.label===base))legs.push({label:base,date:"",mode:"other",excursion:false});
        if(v.kind!=="excursion"||name===base)continue;
        const existing=legs.filter(l=>l.label===name);
        if(existing.length){
            for(const l of existing){l.excursion=true;l.origin=base;l.pending=!l.date;}
        }else legs.push({label:name,date:"",mode:"other",excursion:true,origin:base,pending:true});
    }
    for(const l of legs)l.areas=[...namesByCity.get(l.label)??[]];
    return legs;
}
export function routeSummary(plan:Itinerary,stays:Stay[],separator=" · ") {
    const legs=mapLegs(plan,stays);
    const shown=new Set<string>();
    const course=legs.map(leg=>{
        if(shown.has(leg.label))return leg.label;
        shown.add(leg.label);
        return leg.label+(leg.areas?.length?" ("+leg.areas.join(", ")+")":"");
    });
    const dated=legs.some(l=>l.date);
    const main=course.filter((_,i)=>!legs[i].excursion&&(!dated||legs[i].date)&&(!legs[i-1]?.excursion||legs[i-1].origin!==legs[i].label));
    const extras=legs.filter(l=>!l.date&&!l.excursion&&dated);
    const visits=legs.filter(l=>l.excursion).map(l=>l.label+" (de "+l.origin+(l.pending?", data a definir":"")+")");
    return [main.join(separator),visits.length?"Excursões · "+[...new Set(visits)].join(", "):"",extras.length?"Locais a confirmar · "+extras.map(l=>l.label).join(", "):""].filter(Boolean).join("   /   ");
}

export function review(draft:ItineraryDraft,facts?:ItineraryFacts|null) {
    const issues:{section:string;message:string;important:boolean}[]=[];
    const warn=(section:string,message:string,important=false)=>issues.push({section,message,important});
    const important=(section:string,message:string)=>warn(section,message,true);
    const {itinerary:plan}=draft;
    const days=plan.days;
    const first=days[0]?.date,last=days.at(-1)?.date??"";
    const range=facts&&(flightRange(facts)??facts);
    if(range?.partida&&range.regresso&&(range.partida!==first||range.regresso!==last))
        important("cover","Datas diferentes das da viagem ("+range.partida+" a "+range.regresso+"). Confirma ida e regresso.");
    const all=norm(days.map(day=>[day.base,day.title,...day.excursions??[],...dayActivities(day),...day.transports?.map(t=>t.route)??[]].join(" ")).join(" "));
    for(const item of facts?.obrigatorios?.split("\n").filter(x=>x.trim())??[])
        if(!searchNames(item.trim()).some(n=>all.includes(norm(n))))important("cover","Não encontrei no programa o pedido «"+item+"».");
    for(const line of facts?.resumo.split("\n")??[]) {
        const flight=line.match(/N.º voo:\s*([A-Z0-9 -]+)/i)?.[1]?.trim();
        if(flight&&!all.replaceAll(" ","").includes(norm(flight).replaceAll(" ","")))important("cover","Confirma o voo "+flight+" que não encontrei nos dias.");
        const activity=line.match(/^Atividade:\s*([^·]+)/)?.[1]?.trim();
        if(activity&&!all.includes(norm(activity)))important("cover","Confirma a atividade reservada «"+activity+"».");
    }
    for (const stay of facts?.alojamentos??[]) if(!draft.stays.some(s=>s.entrada===stay.entrada&&s.saida===stay.saida&&norm(s.nome)===norm(stay.nome)))important("stays","Revê o alojamento de "+stay.entrada+" a "+stay.saida+".");
    for (const h of draft.stays)if(h.entrada<first||h.saida>last||h.saida<=h.entrada)important("stays","Revê as datas de "+h.nome+".");
    if(uniqueTips(plan.tips).length<plan.tips.length)warn("cover","Há dicas repetidas. Revê a lista antes de exportar.");
    const mapped=mapLegs(plan,draft.stays);
    for(const l of mapped)if(l.pending)warn("cover","Excursão a "+l.label+" no mapa, ainda sem dia no programa.");
    const unplaced=mapped.filter(l=>!l.date&&!l.pending);
    if(unplaced.length)warn("cover","Confirma a ordem dos destinos sem dia associado · "+unplaced.map(l=>l.label).join(", "));
    if(!plan.route.some(Boolean))warn("cover","Adiciona destinos ao mapa.");
    if(!plan.support)warn("cover","Confirma se deves incluir contactos de apoio e assistência.");
    const seen=new Map<string,number>();
    days.forEach((day,i)=>{
        const note=(text:string,priority=false)=>warn(String(i),"Dia "+(i+1)+" · "+text,priority);
        if(i&&Date.parse(day.date)-Date.parse(days[i-1].date)!==86400000)note("Há um intervalo entre datas.",true);
        if(!dayActivities(day).length&&!day.transports?.length)note("Falta o programa ou um transporte.",true);
        for(const value of [...dayActivities(day).map(placeName),day.lunch?.nome,day.dinner?.nome]) {
            if(!value)continue;
            const key=norm(value);
            if(key.length<4)continue;
            if(seen.has(key))note(value+" também aparece no dia "+seen.get(key)+".");
            else seen.set(key,i+1);
        }
        if([day.lunch,day.dinner].some(m=>m&&genericMeal(m.nome)))note("Sugestão genérica de refeição. Escolhe um local ou deixa apenas a zona.");
        for(const t of day.transports??[])if(!t.departure.match(/\d{1,2}[:h]\d{2}/)||!t.arrival.match(/\d{1,2}[:h]\d{2}/))note("Confirma os horários de "+t.route+".");
    });
    return issues;
}

export function excursionDays(draft:ItineraryDraft,base:string){
    const city=(v:string)=>norm(displayPlace(v)??v);
    return draft.itinerary.days.flatMap((day,index)=>{
        if(!base||city(day.base)!==city(base)||day.locked||day.tickets||day.excursions?.some(Boolean)||
            draft.transitDates.includes(day.date)||draft.stays.some(h=>h.saida===day.date||h.entrada===day.date)||
            (day.transports??[]).filter(t=>!t.status).length>10||day.transports?.some(t=>t.status==="confirmed"||t.status==="planned"||t.bookingUrl)||
            /\b(chegada|partida|excursao|voo|check in|check out)\b/.test(norm(day.title))||
            /\b(reserva confirmada|bilhetes comprados|voo|check in|check out)\b/.test(norm([day.logistics,...dayActivities(day)].join(" "))))return [];
        const load=dayActivities(day).filter(Boolean).length+(day.transports?.length??0)*2;
        const free=/\b(dia livre|tempo livre|sem programa)\b/.test(norm(day.title));
        return [{index,day,score:load-(free?100:0),reason:free?"Dia livre":"Menos atividades a substituir"}];
    }).sort((a,b)=>a.score-b.score);
}

export function applyExcursion(draft:ItineraryDraft,index:number,proposal:Itinerary["days"][number],editing:number|null){
    const place=proposal.excursions?.[0];
    const current=draft.itinerary.days[index];
    if(!place||!current||proposal.date!==current.date||current.base!==proposal.base||
        !excursionDays(draft,current.base).some(row=>row.index===index))return draft;
    const mapVisits=draft.itinerary.mapVisits?.filter((v,i)=>i!==editing&&norm(mapPlace(v.place))!==norm(place));
    return {...draft,itinerary:{...draft.itinerary,mapVisits,days:draft.itinerary.days.map((d,i)=>i===index?proposal:d)},
        photoQueries:draft.photoQueries.map((q,i)=>i===index+1?place:q),
        photoPins:draft.photoPins?.map((q,i)=>i===index+1?"":q)};
}

// Only content used for travel checks affects acknowledgement. Ignore photos,
// language, locks and presentation changes.
export function reviewSnapshot(draft:ItineraryDraft,facts?:ItineraryFacts|null,issues=review(draft,facts)){
    const {itinerary:p}=draft;
    return JSON.stringify([1,p.days.map(d=>[d.date,d.title,d.base,d.excursions,d.morning,d.afternoon,d.evening,d.alternatives,
        d.lunch,d.dinner,d.transports,d.tickets,d.logistics]),p.route,p.mapVisits,p.tips,p.support,
        draft.stays,draft.transitDates,facts?.partida,facts?.regresso,facts?.resumo,facts?.obrigatorios,
        facts?.alojamentos,facts?.dias_transito,issues]);
}
