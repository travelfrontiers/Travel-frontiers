import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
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
const maxPhotoBytes = 2700 * 1024;
const searchConcurrency = 4;

function photoQuery(value: string) {
    // The editor and the writer both use forms like "Senso-ji, Tokyo".
    const query = value.normalize("NFC").trim().replace(/\s*[,，–—·]\s*/gu, " ").replace(/\s+/g, " ");
    if (/\b(?:airport|airline|aeroporto|station|railway|metro)\b/i.test(query)) return "";
    return /^[\p{L}][\p{L}\p{M}\d ()'’-]{2,100}$/u.test(query) ? query : "";
}

function plainMetadata(value: string) {
    return value.replace(/<[^>]*>/g, "").replace(/&(amp|quot|apos|nbsp|lt|gt|#39);/gi, entity => {
        return ({ "&amp;": "&", "&quot;": '"', "&apos;": "'", "&nbsp;": " ", "&lt;": "<", "&gt;": ">", "&#39;": "'" } as Record<string, string>)[entity.toLowerCase()];
    }).replace(/\s+/g, " ").trim().slice(0, 160);
}


type Credit = Pick<ItineraryPhoto,"author"|"source"|"license"|"licenseUrl"|"location">;
type Stock = Credit & {file:string; tags:string[]};
type Candidate = Credit & {url?:string;file?:string;score:number};
type Pexels = {width:number;height:number;url:string;alt?:string;photographer:string;src?:{large2x?:string;landscape?:string}};
const folded=(s:string)=>s.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replace(/[^\p{L}\d]+/gu," ").trim();
const folder=join(process.cwd(),"public","itinerary-covers");
let stock:Promise<Stock[]>|undefined;
async function catalogue(query:string) {
    stock??=readFile(join(folder,"credits.json"),"utf8").then(s=>JSON.parse(s) as Stock[]).catch(()=>[]);
    const key=" "+folded(query)+" ";
    return (await stock).map(item=>({...item,score:folded(item.location)===key.trim()?5:2}))
        .filter(item=>item.score===5||item.tags.some(tag=>key.includes(" "+tag+" "))).sort((a,b)=>b.score-a.score);
}

// Cache only public search metadata in the running process, never trip data or credentials.
const searches=new Map<string,{until:number;items:Candidate[]}>();
const pause=new Map<string,number>();
async function lookup(provider:string,query:string,load:()=>Promise<Candidate[]>) {
    const key=provider+"|"+query;
    const cached=searches.get(key);
    if(cached&&cached.until>Date.now())return cached.items;
    if((pause.get(provider)??0)>Date.now())return [];
    try {
        const items=await load();
        if(searches.size>=180)searches.delete(searches.keys().next().value!);
        searches.set(key,{items,until:Date.now()+(items.length?6*3600000:180000)});
        return items;
    } catch {return [];}
}
function checkResponse(res:Response,provider:string) {
    if(res.status===429 || res.status===401 || res.status===403) {
        const seconds=Number(res.headers.get("retry-after"))||120;
        pause.set(provider,Date.now()+Math.max(30,seconds)*1000);
    }
    if(!res.ok)throw new Error("Fonte de imagens indisponível.");
}
const safeUrl=(s:string,origin:string)=>{
    const u=URL.parse(s);
    return u?.origin===origin&&!u.username&&!u.password?u.href:undefined;
};
function relevance(query:string,description:string) {
    const text=folded(description);
    if(/\b(?:selfie|headshot|portrait|fashion|model posing|illustration|logo|diagram|map|flag|postcard|drawing|poster|collage|advertisement)\b/.test(text))return -1;
    const words=folded(query).split(" ").filter(w=>w.length>1&&!/^(?:view|panorama|landscape|night|sunset|skyline|scenic|aerial|beautiful|city|old|town|temple|street|island|square|and|the|of|at|in|mountain|park|river|bridge|beach|national|sky|valley|harbour|bay|palace|castle|garden)$/.test(w));
    const hits=words.filter(w=>(" "+text+" ").includes(" "+w+" ")).length;
    if(!hits||!words.length)return 0;
    return hits/words.length*6+(/\b(panorama|sunset|aerial|sunrise|skyline|golden hour|landscape)\b/.test(text)?1:0);
}
function pexels(query:string,signal:AbortSignal,id?:string) {
    const key=process.env.PEXELS_API_KEY?.trim();
    if(!key)return Promise.resolve([]);
    return lookup("pexels",query+"|"+(id??""),async()=>{
        const params=new URLSearchParams({query,orientation:"landscape",per_page:"15"});
        const url=id?"https://api.pexels.com/v1/photos/"+id:"https://api.pexels.com/v1/search?"+params;
        const res=await fetch(url,{headers:{...headers,Authorization:key},signal,redirect:"error",cache:"no-store"});
        checkResponse(res,"pexels");
        const json=await res.json();
        const entries:Pexels[]=id?[json]:json.photos??[];
        return entries.flatMap(p=>{
            const url=safeUrl(p.src?.large2x??p.src?.landscape??"","https://images.pexels.com");
            const source=safeUrl(p.url,"https://www.pexels.com");
            if(!url||!source||!p.photographer||p.width<900||p.height<450||p.width/p.height<1.17)return [];
            const score=relevance(query,(p.alt??"")+" "+source);
            if(!id&&score<3)return [];
            return [{source,url,author:plainMetadata(p.photographer)+" · Pexels",license:"Pexels",licenseUrl:"https://www.pexels.com/license/",
                location:query,score:score+1.5-Math.abs(1.7-p.width/p.height)}];
        }).sort((a,b)=>b.score-a.score);
    });
}

function commons(query:string,signal:AbortSignal,title?:string){
    return lookup("commons",query+"|"+(title??""),async()=>{
        const params = new URLSearchParams({
            action:"query",prop:"imageinfo",iiprop:"url|extmetadata",iiurlwidth:"1280",format:"json",formatversion:"2",
            iiextmetadatafilter:"Artist|Attribution|LicenseShortName|LicenseUrl|Restrictions",
        });
        if(title)params.set("titles",title);
        else for(const [k,v] of Object.entries({generator:"search",gsrnamespace:"6",gsrsearch:query+" filetype:bitmap",gsrlimit:"8"}))params.set(k,v);
        const res=await fetch(sourceHost+"/w/api.php?"+params,{headers,signal,redirect:"error"});
        checkResponse(res,"commons");
        const data=await res.json() as {query?:{pages?:CommonsPage[]}};
        const entries:Candidate[]=[];
        for(const candidate of data.query?.pages??[]){
            const img=candidate.imageinfo?.[0],meta=img?.extmetadata;
            const license=meta?.LicenseShortName?.value??"";
            if(!img||meta?.Restrictions?.value?.trim()||!/^(?:CC BY(?:-SA)? [1-4]\.0|CC0(?: 1\.0)?|Public domain)$/i.test(license))continue;
            const author=plainMetadata(meta?.Attribution?.value||meta?.Artist?.value||"");
            const licenseUrl=safeUrl(meta?.LicenseUrl?.value??"","https://creativecommons.org");
            if(/^CC BY/i.test(license)&&(!author||!licenseUrl))continue;
            const url=URL.parse(img.thumburl??"");
            const source=safeUrl(img.descriptionurl??"",sourceHost);
            if(!url||!photoHosts.has(url.origin)||url.username||url.password||!source||!img.thumbwidth||!img.thumbheight||img.thumbwidth<600||img.thumbwidth/img.thumbheight<1.1)continue;
            const score=relevance(query,decodeURIComponent(source));
            if(score<0&&!title)continue;
            entries.push({source,url:url.href,author,license,licenseUrl,location:query,score:score-(candidate.index??1)/6});
        }
        return entries.sort((a,b)=>b.score-a.score);
    });
}

async function prepare(candidate:Candidate,signal:AbortSignal,cover:boolean,limit:number) {
    try {
        let bytes:Buffer;
        if(candidate.file)bytes=await readFile(join(folder,candidate.file));
        else {
            if(!candidate.url)return null;
            const res=await fetch(candidate.url,{headers,redirect:"error",signal});
            if(!res.ok||!/^image\/(?:jpeg|png|webp)(?:;|$)/i.test(res.headers.get("content-type")??"")){
                await res.body?.cancel();return null;
            }
            bytes=await readBounded(res.body,4*1024*1024);
        }
        const original=sharp(bytes,{limitInputPixels:16_000_000}).rotate();
        const meta=await original.metadata();
        if(!meta.width||!meta.height||meta.width<560||meta.height<300||meta.width/meta.height<1.09||!["jpeg","png","webp"].includes(meta.format))return null;
        const pixels=await original.clone().resize(96,60,{fit:"fill"}).greyscale().raw().toBuffer();
        let sum=0,squares=0,edges=0;
        pixels.forEach((v,i)=>{sum+=v;squares+=v*v;if(i%96)edges+=Math.abs(v-pixels[i-1]);});
        const light=sum/pixels.length,contrast=Math.sqrt(squares/pixels.length-light*light);
        const score=candidate.score+Math.min(contrast/18,3)+Math.min(edges/pixels.length/6,2)
            -Math.abs(light-130)/40-Math.abs(meta.width/meta.height-(cover?1.45:1.9));
        if(contrast<10||light<18||light>242)return null;
        const {author,source,location,license,licenseUrl}=candidate;
        for(const [width,quality] of [[cover?1600:1120,85],[cover?1280:960,76],[cover?960:800,68],[720,60]]){
            const {data:buffer,info}=await original.clone().resize({width,withoutEnlargement:true}).jpeg({quality,optimiseCoding:true}).toBuffer({resolveWithObject:true});
            if(buffer.length<=limit){
                const item:ItineraryPhoto={buffer,type:"jpg",width:info.width,height:info.height,author,source,location,license,licenseUrl};
                return {item,score};
            }
        }
    }catch{ /* A broken thumbnail must not suppress the rest of the selection. */ }
    return null;
}


async function choices(query:string,cover:boolean,signal:AbortSignal,limit:number,preferred="",gallery=false,used=new Set<string>()) {
    if(!query)return [];
    const timeout=AbortSignal.any([signal,AbortSignal.timeout(5500)]);
    const local=await catalogue(query);
    if(preferred){
        const id=preferred.match(/^https:\/\/www\.pexels\.com\/photo\/(?:[\w-]*-)?(\d+)\/?$/)?.[1];
        const title=preferred.match(/^https:\/\/commons\.wikimedia\.org\/wiki\/(File:[^?#]+)$/)?.[1];
        let pinned=local.find(c=>c.source===preferred) as Candidate|undefined;
        if(!pinned&&id)pinned=(await pexels(query,timeout,id)).find(c=>c.source===preferred);
        if(!pinned&&title)try{pinned=(await commons(query,timeout,decodeURIComponent(title))).find(c=>c.source===preferred);}catch{}
        if(pinned){
            const result=await prepare(pinned,timeout,cover,limit);
            if(result)return [result.item];
        }
        // Never silently switch a manually selected image.
        return [];
    }
    const [a,b]=await Promise.all([pexels(query,timeout),commons(query,timeout)]);
    const n=gallery?4:1;
    const bestA=a.filter(x=>!used.has(x.source)).slice(0,n);
    const bestB=b.filter(x=>!used.has(x.source)).slice(0,n);
    const pool=Array.from({length:n},(_,i)=>[bestA[i],bestB[i]]).flat().filter(Boolean);
    pool.push(...local);
    const results=[];
    const tried=new Set<string>();
    for(const c of [...pool,...a.slice(n,n+2),...b.slice(n,n+2)]){
        if(tried.has(c.source)||used.has(c.source)||(!c.file&&timeout.aborted))continue;
        tried.add(c.source);
        const result=await prepare(c,timeout,cover,limit);
        if(result)results.push(result);
        if(results.length>=(gallery?6:2))break;
    }
    return results.sort((a,b)=>b.score-a.score).map(r=>r.item);
}

export async function photoOptions(value:string,cover:boolean){
    const query=photoQuery(value);
    if(!query)throw new TypeError("Indica o nome de um local público para procurar fotografias.");
    const results=await choices(query,cover,AbortSignal.timeout(14000),210*1024,"",true);
    return Promise.all(results.map(async p=>({
        source:p.source,author:p.author,license:p.license,location:p.location,
        thumbnail:"data:image/jpeg;base64,"+(await sharp(p.buffer).resize(420,265,{fit:"cover"}).jpeg({quality:79}).toBuffer()).toString("base64"),
    })));
}

export async function loadItineraryPhotos(cover:string,days:string[],pins:string[]=[],fallbacks:string[]=[]){
    const requested=[cover,...days].map(photoQuery);
    const results:(ItineraryPhoto|null)[]=requested.map(()=>null);
    const signal=AbortSignal.timeout(30000);
    const used=new Set<string>(pins.filter(Boolean));
    const queries=new Set<string>();
    let budget=maxPhotoBytes;
    const perDay=Math.min(245*1024,Math.floor((budget-380*1024)/Math.max(1,requested.slice(1).filter(Boolean).length)));
    const indexes=requested.map((_,i)=>i).filter(i=>{
        const key=requested[i].toLowerCase();
        if(!key||(!pins[i]&&queries.has(key)&&!fallbacks.length))return false;
        queries.add(key);return true;
    });
    for(let i=0;i<indexes.length;i+=searchConcurrency){
        const batch=indexes.slice(i,i+searchConcurrency);
        const photos=await Promise.all(batch.map(async slot=>{
            const limit=slot===0?380*1024:perDay;
            const options=await choices(requested[slot],!slot,signal,limit,pins[slot],false,pins[slot]?new Set():used);
            const fallback=photoQuery(fallbacks[slot]??"");
            if(!pins[slot]&&!options.length&&fallback&&fallback!==requested[slot]){
                return choices(fallback,!slot,signal,limit,"",false,used);
            }
            return options;
        }));
        for(const [offset,slot] of batch.entries()){
            const item=photos[offset].find(x=>(pins[slot]===x.source||!used.has(x.source))&&x.buffer.length<=budget);
            if(!item)continue;
            results[slot]=item;
            used.add(item.source);
            budget-=item.buffer.length;
        }
    }
    return results;
}
