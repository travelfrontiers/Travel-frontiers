import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {isIP} from "node:net";
import {supabaseAdminConfig} from "@/lib/crm-api";
import {rpc} from "@/lib/crm-office-api";

export const origin="https://www.travelfrontiers.pt";
const allowedOrigins = new Set([origin,"https://travelfrontiers.pt"]);
const slug=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const cookieName="tf_forum_vote";
export const validPost=(id:unknown):id is string=>typeof id==="string"&&id.length<=120&&slug.test(id);
export const allowed=(r:Request)=>allowedOrigins.has(r.headers.get("origin")||"");
export const config=()=>{
 const key=process.env.CRM_OPERATIONS_READ_KEY, db=supabaseAdminConfig();
 return process.env.VERCEL_ENV==="production"&&key&&key.length>=32&&db ? {db,key} : null;
};
export function result(req:Request, value:Record<string,unknown>,status=200,cookie?:string){
 const headers=new Headers({"cache-control":"private, no-store","vary":"Origin","x-robots-tag":"noindex",
  "access-control-allow-credentials":"true","access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"content-type"});
 if(allowed(req))headers.set("access-control-allow-origin",req.headers.get("origin")!);
 if(cookie)headers.set("set-cookie",`${cookieName}=${cookie}; Path=/api/forum/likes; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax`);
 return status===204?new Response(null,{status,headers}):Response.json(value,{status,headers});
}
export function preflight(req:Request){return result(req,{},allowed(req)?204:403);}
export function secretHash(key:string,domain:string,raw:string){
 return createHmac("sha256",key).update(domain+"\0"+raw).digest("hex");
}
export function peer(req:Request,key:string){
 const ip=req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()||"";
 return isIP(ip) ? secretHash(key,"forum-peer-v1",ip) : null;
}
export async function allowedPost(id:string){
 const r=await fetch(origin+"/forum/posts/index.json",{next:{revalidate:180},signal:AbortSignal.timeout(6000)});
 if(!r.ok)throw Error("forum_index_unavailable");
 const data:unknown=await r.json();
 if(!Array.isArray(data))throw Error("forum_index_invalid");
 return data.some(x=>x&&x.id===id);
}
export async function body(req:Request,max=18000):Promise<Record<string,unknown>|null>{
 if(!req.headers.get("content-type")?.startsWith("application/json")||Number(req.headers.get("content-length")||0)>max)return null;
 const stream=req.body?.getReader();
 if(!stream)return null;
 const dec=new TextDecoder();let raw="",len=0;
 try{
  for(;;){const {done,value}=await stream.read();if(done)break;len+=value.byteLength;if(len>max){await stream.cancel().catch(()=>{});return null;}raw+=dec.decode(value,{stream:true});}
  const parsed:unknown=JSON.parse(raw+dec.decode());
  return parsed!==null&&typeof parsed==="object"&&!Array.isArray(parsed)?parsed as Record<string,unknown>:null;
 }catch{return null;}
}
export function existingVote(r:Request,key:string){
 const v=r.headers.get("cookie")?.split(/;\s*/).find(x=>x.startsWith(cookieName+"="))?.slice(cookieName.length+1)||"";
 const m=/^([A-Za-z0-9_-]{32})\.([0-9a-f]{64})$/.exec(v);
 if(!m)return null;
 return timingSafeEqual(Buffer.from(m[2],"hex"),Buffer.from(secretHash(key,"forum-vote-cookie-v1",m[1]),"hex"))?m[1]:null;
}
export function newVote(key:string){
 const id=randomBytes(24).toString("base64url");
 return {id,signed:id+"."+secretHash(key,"forum-vote-cookie-v1",id)};
}
export type EngagementConfig=NonNullable<ReturnType<typeof config>>;
export function throttle(cfg:EngagementConfig,kind:"like"|"comment",ip:string,id:string){
 return rpc<string>(cfg.db,"tf_forum_try_event",{p_kind:kind,p_peer:ip,p_key:id});
}
