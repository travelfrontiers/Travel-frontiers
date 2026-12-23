import { supabaseAdminConfig } from "@/lib/crm-api";
import { publicShare } from "@/lib/crm-travel-document-shares";
export const runtime="nodejs";
const headers={"Cache-Control":"private, no-store, max-age=0","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Content-Type":"text/plain; charset=utf-8"};
export async function GET(_:Request,{params}:{params:Promise<{token:string}>}){
  try{
    const config=supabaseAdminConfig();if(!config)throw Error();
    const url=await publicShare(config,(await params).token);
    if(url)return new Response(null,{status:302,headers:{...headers,Location:url}});
    return new Response("Documento indisponível ou ligação expirada. / Document unavailable or link expired.",{status:404,headers});
  }catch{return new Response("Documento temporariamente indisponível. / Document temporarily unavailable.",{status:503,headers});}
}
