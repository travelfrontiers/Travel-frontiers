import type { ItineraryDraft } from "./itinerary-draft";
import type { ItineraryPhoto } from "./itinerary-images";
import { categories, datePT, genericMeal, usefulPin, mapLink, periods, periodNames, placeName, routeSummary, topic, transportDetails } from "./itinerary-guide";

const e=(txt:string)=>txt.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
const link=(address:string|undefined,txt:string)=>{
    const u=address&&URL.parse(address);
    return u&&u.protocol==="https:"&&!u.username&&!u.password?'<a rel="noopener noreferrer" target="_blank" href="'+e(u.href)+'">'+e(txt)+'</a>':"";
};
function image(photo:ItineraryPhoto|null){
    if(!photo)return "";
    return '<figure><img alt="'+e(photo.location)+'" src="data:image/'+(photo.type==="jpg"?"jpeg":"png")+';base64,'+photo.buffer.toString("base64")+'"><figcaption>'+link(photo.source,photo.author||photo.location)+" · "+(link(photo.licenseUrl,photo.license)||e(photo.license))+'</figcaption></figure>';
}
// Static, script-free download. It never needs a CRM token or a public trip URL.
export function mobileGuide(draft:ItineraryDraft,photos:(ItineraryPhoto|null)[],locale="pt-PT",T:(s:string)=>string=s=>s,original=draft.itinerary){
    const {itinerary:plan,stays}=draft;
    const chips=plan.days.map(d=>'<a href="#dia-'+d.number+'">'+d.number+'</a>').join("");
    const days=plan.days.map((d,i)=>{
        const hotel=stays.find(h=>h.entrada<=d.date&&h.saida>d.date);
        const events=periods.map((key,j)=>!d[key].length?"":'<h3>'+e(T(periodNames[j]))+'</h3>'+d[key].map((item,n)=>{
            const [label,...more]=item.split(" — ");
            const place=placeName(original.days[i][key][n]??label);
            return '<div class="stop"><b>'+e(label)+'</b> '+e(more.join(" — "))+'<small>'+(usefulPin(place)?link(mapLink(place,d.base),T("Mapa"))+link(mapLink(place,d.base,true),T("Direções")):"")+'</small></div>';
        }).join("")).join("");
        const meals=[d.lunch,d.dinner].map((m,n)=>m?'<div class="box"><h3>'+(e(T(n?"Jantar":"Almoço")))+'</h3><b>'+e(m.nome)+'</b><p>'+e([m.porque,m.morada,m.preco].filter(Boolean).join(" · "))+'</p>'+(!genericMeal(m.nome)?link(m.maps,T("Ver no mapa")):"")+'</div>':"").join("");
        return '<article id="dia-'+d.number+'"><span>'+e(T("DIA"))+' '+d.number+" · "+e(datePT(d.date,locale))+'</span><h2>'+e(d.title)+'</h2><b>'+e(d.base)+'</b><p>'+e(d.overview||"")+'</p>'+image(photos[i+1])+'<p>'+e(d.highlight)+'</p>'+
        stays.filter(h=>[h.entrada,h.saida].includes(d.date)).map(h=>'<p>'+(h.entrada===d.date?"Check-in · ":"Check-out · ")+e(h.nome)+'</p>').join("")+
        (d.transports??[]).map(t=>'<div class="box"><b>'+e(t.route)+'</b><p>'+e(transportDetails(t,T))+'</p>'+link(t.bookingUrl,T("Consultar transporte"))+'</div>').join("")+
        link(d.tickets,T("Bilhetes e reservas"))+events+meals+'<p>'+e(d.logistics)+'</p>'+(hotel?link(mapLink(hotel.nome.replace(/ \(por confirmar\)$/i,""),"",true),T("Regressar ao hotel")):"")+
        '<a href="#inicio">'+e(T("Voltar ao índice"))+'</a></article>';
    }).join("");
    return '<!doctype html><html lang="'+e(locale)+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; img-src data:; style-src &#39;unsafe-inline&#39;; base-uri &#39;none&#39;; form-action &#39;none&#39;"><title>'+e(plan.title)+'</title><style>'+
    '*{box-sizing:border-box}body{margin:auto;max-width:740px;background:#f6f4ee;color:#102c40;font:17px/1.53 system-ui;overflow-wrap:anywhere}header,article,section{padding:24px}header{background:#102c40;color:white}span,h3{font-size:.84rem;text-transform:uppercase;letter-spacing:.08em;color:#a23f10}header span{color:#f3be7c}h1,h2{line-height:1.13;letter-spacing:-.03em}h2{font-size:1.8rem;margin:10px 0}article,section{margin:14px 0;background:white;scroll-margin-top:70px}figure{margin:18px 0}img{width:100%;border-radius:12px}figcaption{font-size:.72rem}nav{background:#102c40;position:sticky;top:0;display:flex;overflow:auto;padding:8px;gap:6px}a{color:#075b60;display:inline-block;font-weight:650;padding:9px 10px 9px 0;margin-right:8px}nav a{min-width:44px;text-align:center;padding:9px;margin:0;text-decoration:none;background:#284959;color:white;border-radius:12px}nav a:first-child{padding-inline:12px;min-width:fit-content}p{white-space:pre-line}.stop{border-bottom:1px solid #dae2e3;padding:10px 0}.box{background:#ecf5f4;border-radius:12px;padding:14px;margin:10px 0}.box h3,.box p{margin:4px 0}small{display:block}article:target{border-top:4px solid #b9511b}</style>'+
    '<header id="inicio"><span>Travel Frontiers · '+e(T("Guia de viagem"))+'</span><h1>'+e(plan.title)+'</h1>'+image(photos[0])+'<p>'+e(plan.introduction)+'</p>'+e(routeSummary(original,stays))+'</header><nav><a href="#info">'+e(T("Guia"))+'</a>'+chips+'</nav>'+
    '<section><h2>'+e(T("O teu percurso"))+'</h2>'+plan.days.map(d=>'<div><a href="#dia-'+d.number+'">'+d.number+' · '+e(d.title)+'</a></div>').join("")+'</section>'+days+
    '<section id="info"><h2>'+e(T("Antes de partir"))+'</h2>'+categories.map((category,i)=>{
        const tips=plan.tips.filter((_,j)=>(topic(original.tips[j])<0?categories.length-1:topic(original.tips[j]))===i);
        return tips.length?'<h3>'+e(T(category))+'</h3>'+tips.map(t=>'<p>'+e(t)+'</p>').join(""):"";
    }).join("")+(plan.support?'<h3>'+e(T("Apoio em viagem"))+'</h3><p>'+e(plan.support)+'</p>':"")+'<a href="#inicio">'+e(T("Voltar ao índice"))+'</a></section></html>';
}
