import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import sharp from "sharp";
import { gunzipSync } from "node:zlib";
import type { Geo } from "./itinerary-destinations";

type Point = { x:number; y:number };
export type FeatureLabel = Point & {name:string; kind:string; rank:number};
export type Cartography = {
    image:Buffer;
    points:Point[];
    labels:FeatureLabel[];
    metresPerPoint:number;
};

const rad = Math.PI / 180;
const project = ({lon,lat}: Geo) => ({
    x:(lon+180)/360,
    y:(1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,lat))*rad))/Math.PI)/2,
});
const layers=["landcover","landuse","park","water","waterway","building","transportation","transportation_name","place","poi"];
const streets: Record<string,number>={motorway:2.6,trunk:2.3,primary:2.1,secondary:1.75,tertiary:1.5,minor:1.15,service:0.72,path:0.48,track:0.46,rail:0.75};
const cache=new Map<string,{data:Buffer;until:number}>();
let cachedBytes=0;

// Only public tile indices leave the server. No itinerary text, bookings or customer IDs.
async function tile(key:string,signal:AbortSignal){
    const hit=cache.get(key);
    if(hit&&hit.until>Date.now())return hit.data;
    const r=await fetch("https://tiles.openfreemap.org/planet/latest/"+key+".pbf",{
        headers:{"User-Agent":"TravelFrontiersItinerary/1.1 (https://www.travelfrontiers.pt)"},
        signal,redirect:"error",cache:"no-store"
    });
    if(!r.ok||!r.body)throw new Error("Tile unavailable");
    const reader=r.body.getReader(), chunks:Uint8Array[]=[];
    let bytes=0;
    for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        bytes+=value.length;
        if(bytes>1_800_000){await reader.cancel();throw new Error("Tile too large");}
        chunks.push(value);
    }
    const raw=Buffer.concat(chunks);
    const data=raw[0]===31&&raw[1]===139?gunzipSync(raw,{maxOutputLength:2_000_000}):raw;
    cachedBytes-=cache.get(key)?.data.length??0;
    cache.set(key,{data,until:Date.now()+3600_000});
    cachedBytes+=data.length;
    while(cache.size>72||cachedBytes>12*1024*1024){
        const first=cache.keys().next().value!;
        cachedBytes-=cache.get(first)!.data.length;cache.delete(first);
    }
    return data;
}

function styling(layer:string,kind:string,polygon:boolean,city:boolean):string {
    const stroke=(color:string,width:number)=>'fill="none" stroke="'+color+'" stroke-width="'+width+'"';
    if(layer==="transportation"){
        const size=streets[kind];
        if(!size||(!city&&size<1.6))return "";
        if(kind==="rail")return stroke("#9eabb0",city?0.65:0.35)+' stroke-dasharray="3,2"';
        if(!city)return stroke("#d4cabb",size*0.26);
        return stroke(size>=1.75?"#edbd7e":size<0.7?"#d0cabe":"#ffffff",size);
    }
    if(layer==="waterway")return stroke("#89c9da",kind==="river"?1.8:0.65);
    if(!polygon)return "";
    if(layer==="water")return 'fill="#a5d9e7"';
    if(layer==="building")return city?'fill="#d8d1c4"':"";
    if(layer==="park")return 'fill="#bcdabe"';
    if(layer==="landcover")return 'fill="'+(kind==="wood"?"#c3dcbc":kind==="grass"?"#d8e6c6":kind==="sand"?"#f5e1b4":"#e6ead2")+'"';
    if(layer==="landuse")return 'fill="'+(kind==="residential"?"#eae6df":kind==="industrial"?"#e1dedc":kind==="pitch"?"#bbd9b8":"#e1e6d7")+'"';
    return "";
}

// Render a bounded, user-requested view. All text is drawn separately by PDFKit.
export async function cartography(places:Geo[],w:number,h:number):Promise<Cartography|null>{
    if(!places.length||places.some(p=>Math.abs(p.lat)>84))return null;
    const city=places.length===1;
    const projected=places.map(project);
    const xs=projected.map(p=>p.x),ys=projected.map(p=>p.y);
    const dx=Math.max(...xs)-Math.min(...xs),dy=Math.max(...ys)-Math.min(...ys);
    if(dx>0.15||dy>0.15)return null;
    const cx=Math.min(...xs)+dx/2,cy=Math.min(...ys)+dy/2;
    const latitude=Math.atan(Math.sinh(Math.PI*(1-2*cy)));
    const circumference=40075017*Math.cos(latitude);
    const scale=city?circumference*w/1920:Math.min((w-128)/Math.max(dx,0.0007),(h-104)/Math.max(dy,0.0005));
    const z=Math.min(city?14:13,Math.floor(Math.log2(1.9*scale/w)));
    const count=2**z,side=scale/count;
    const left=cx-w/(2*scale),top=cy-h/(2*scale);
    const toPanel=(p:Point)=>({x:(p.x-left)*scale,y:(p.y-top)*scale});
    const tiles:{x:number;y:number;data?:VectorTile}[]=[];
    for(let x=Math.floor(left*count);x<=Math.floor(left*count+w/side);x++)
        for(let y=Math.floor(top*count);y<=Math.floor(top*count+h/side);y++)tiles.push({x,y});
    if(!tiles.length||tiles.length>12)return null;
    const cancel=new AbortController();
    const timer=setTimeout(()=>cancel.abort(),10500);
    try {
        let next=0;
        await Promise.all(Array.from({length:Math.min(4,tiles.length)},async()=>{
            while(next<tiles.length&&!cancel.signal.aborted){
                const t=tiles[next++];
                const bytes=await tile([z,(t.x+count)%count,t.y].join("/"),cancel.signal);
                t.data=new VectorTile(new Pbf(bytes));
            }
        }));
        if(cancel.signal.aborted)return null;
        const svg=['<svg xmlns="http://www.w3.org/2000/svg" width="'+w*3+'" height="'+h*3+'" viewBox="0 0 '+w+' '+h+'"><rect width="100%" height="100%" fill="#f3f0e5"/>'];
        const labels:FeatureLabel[]=[];
        let verts=0,painted=0;
        for(const [i,t] of tiles.entries()){
            const offset=toPanel({x:t.x/count,y:t.y/count});
            svg.push('<clipPath id="t'+i+'"><rect x="'+offset.x+'" y="'+offset.y+'" width="'+(side+0.2)+'" height="'+(side+0.2)+'"/></clipPath>');
            svg.push('<g clip-path="url(#t'+i+')" stroke-linejoin="round" stroke-linecap="round" fill-rule="evenodd">');
            for(const k of layers){
                const layer=t.data?.layers[k];
                if(!layer||(!city&&["building","transportation_name","poi"].includes(k)))continue;
                const m=side/layer.extent;
                for(let j=0;j<layer.length;j++){
                    const f=layer.feature(j),p=f.properties,kind=String(p.class??"");
                    const style=styling(k,kind,f.type===3,city);
                    const name=String(p["name:pt"]||p["name:latin"]||p["name:en"]||p.name||"").trim();
                    const label=name&&name.length<86&&["place","poi","transportation_name","waterway","park"].includes(k);
                    if(!style&&!label)continue;
                    const [x0,y0,x1,y1]=f.bbox();
                    if(offset.x+x0*m>w||offset.x+x1*m<0||offset.y+y0*m>h||offset.y+y1*m<0)continue;
                    const paths=f.loadGeometry();
                    if(label&&paths[0]?.length){
                        const pos=paths[0][Math.floor(paths[0].length/2)];
                        const x=pos.x*m+offset.x,y=pos.y*m+offset.y;
                        if(pos.x>=0&&pos.x<layer.extent&&pos.y>=0&&pos.y<layer.extent&&x>4&&x<w-4&&y>4&&y<h-4&&labels.length<9000)
                            labels.push({name,x,y,rank:Number(p.rank)||99,kind:k==="poi"?"poi:"+kind:k==="place"?"place:"+kind:k});
                    }
                    if(!style)continue;
                    let data="";
                    for(const path of paths){
                        verts+=path.length;
                        if(verts>450000)return null;
                        data+=path.map((v,n)=>(n?"L":"M")+(v.x*m+offset.x).toFixed(2)+" "+(v.y*m+offset.y).toFixed(2)).join("")+(f.type===3?"Z":"");
                    }
                    if(data){svg.push('<path '+style+' d="'+data+'"/>');painted++;}
                }
            }
            svg.push("</g>");
        }
        if(painted<8)return null;
        svg.push("</svg>");
        const image=await sharp(Buffer.from(svg.join(""))).jpeg({quality:86}).toBuffer();
        if(image.length>340*1024)return null;
        return {image,points:projected.map(toPanel),labels,metresPerPoint:circumference/scale};
    } catch {return null;}
    finally {clearTimeout(timer);cancel.abort();}
}
