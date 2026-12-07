import {after,type NextRequest} from "next/server";
import {notifyPostTripFollowup} from "@/lib/crm-operations-telegram";
import {supabaseAdminConfig} from "@/lib/crm-api";
import {rpc,rows} from "@/lib/crm-office-api";
import {validToken,tokenHash,profile} from "@/lib/crm-post-trip";
export const runtime="nodejs";
const html=(content:string,status=200)=>new Response(`<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Pós-viagem | Travel Frontiers</title><style>body{background:#fff7ed;color:#17212c;font:16px/1.5 system-ui,sans-serif;margin:0;padding:16px}main{box-sizing:border-box;max-width:560px;margin:12px auto;background:#fff;border:1px solid #fed7aa;border-top:4px solid #f97316;border-radius:16px;padding:24px}.brand-logo{display:block;width:72px;height:79px;border-radius:8px}main h1{margin-top:16px}label,select,textarea{display:block;width:100%;margin-bottom:10px}select,textarea{box-sizing:border-box;padding:8px;font:inherit;border:1px solid #64748b;border-radius:6px}label.inline,input[type=checkbox]{display:inline;width:auto}button{margin-top:16px;background:#f97316;color:#251509;border:0;border-radius:24px;font:700 16px system-ui;padding:12px 20px;cursor:pointer}a{color:#9a3412}
.rating{border:0;margin:0 0 16px;padding:0;min-inline-size:0}
.rating legend{font-weight:600;padding:0;margin:0 0 6px}
.stars{display:flex;gap:3px}
.stars label{position:relative;display:grid;place-items:center;width:44px;height:44px;margin:0;cursor:pointer}
.stars input{position:absolute;inset:0;opacity:0;width:100%;height:100%;margin:0;cursor:pointer}
.stars span{display:grid;place-items:center;width:100%;height:100%;border-radius:8px;color:#64748b;font:32px/1 system-ui,sans-serif;pointer-events:none}
.stars span::before{content:"☆"}
.stars input:checked+span,.stars label:has(~ label input:checked) span{color:#a6440c}
.stars input:checked+span::before,.stars label:has(~ label input:checked) span::before{content:"★"}
.stars input:checked+span{background:#ffedd5}
.stars input:focus-visible+span{outline:2px solid #1d4ed8;outline-offset:-2px}
.stars label:hover span{background:#fff7ed}
.rating-scale{margin:2px 0 0;font-size:13px;color:#475569}
.rating-scale .rating-value{display:none;font-weight:600;color:#9a3412}
.rating:has(input:checked) .rating-hint{display:none}
${levels.map((_,i)=>`.rating:has(input[value="${i+1}"]:checked) .rating-value:nth-of-type(${i+2})`).join(",")}{display:inline}
</style></head><body><main><img class="brand-logo" src="/logo-footer.png" width="72" height="79" alt="Travel Frontiers"><h1>Como correu a tua viagem?</h1>${content}</main></body></html>`,{status,headers:{
 "Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
}});
const expired=()=>html("<p>Este link já foi usado, expirou ou não é válido.</p>",404);
const unavailable=()=>html("<p>O formulário está temporariamente indisponível. Tenta novamente mais tarde.</p>",503);
const levels=["Muito fraco","Fraco","Razoável","Bom","Excelente"];
const ratings=(name:string,label:string)=>`<fieldset class="rating" aria-describedby="${name}-scale"><legend>${label}</legend><div class="stars">${levels.map((level,i)=>`<label><input type="radio" name="${name}" value="${i+1}" aria-label="${i+1} ${i===0?"estrela":"estrelas"}: ${level}" required><span aria-hidden="true"></span></label>`).join("")}</div><p class="rating-scale" id="${name}-scale"><span class="rating-hint">Escolhe de 1 a 5 estrelas</span>${levels.map((level,i)=>`<span class="rating-value">${i+1} de 5 · ${level}</span>`).join("")}</p></fieldset>`;
export async function GET(req:NextRequest){
 const t=req.nextUrl.searchParams.get("t"), pilot=req.nextUrl.searchParams.get("teste")==="1", db=supabaseAdminConfig();
 if(!validToken(t))return expired();if(!db)return unavailable();
 try{
  const [record]=await rows<{submitted_at:string|null;expires_at:string;invited_at:string|null;dispatch:string|null}>(db,pilot?"crm_post_trip_pilot":"crm_post_trip",new URLSearchParams({select:pilot?"submitted_at,expires_at":"submitted_at,expires_at,invited_at,dispatch",token_hash:"eq."+tokenHash(t)}));
  if(!record||record.submitted_at||Date.parse(record.expires_at)<=Date.now()||(!pilot&&!record.invited_at&&record.dispatch!=="invite"))return expired();
  return html(`${pilot?'<p><strong>Modo de teste</strong> · A tua resposta ficará separada das avaliações reais e não gera alertas.</p>':""}<p>A resposta é privada e ajuda a Travel Frontiers a melhorar. Não incluas dados de passaporte, de pagamento ou outros dados pessoais nos comentários.</p><form method="post" action="/api/crm/post-trip/feedback"><input type="hidden" name="t" value="${t}">${pilot?'<input type="hidden" name="teste" value="1">':""}${ratings("service","Como avalias o nosso acompanhamento?")}${ratings("trip","Como avalias a viagem no geral?")}<label>O que correu melhor? (opcional)<textarea name="liked" rows="3" maxlength="1500"></textarea></label><label>O que mudarias? (opcional)<textarea name="improvement" rows="3" maxlength="1500"></textarea></label><label class="inline"><input name="contact" type="checkbox" value="yes"> Gostava que me contactassem</label><br><button type="submit">Enviar feedback privado</button></form>${pilot?"":`<p><a href="${profile}">Prefiro deixar uma avaliação pública no Trustpilot</a></p>`}`);
 }catch{return unavailable();}
}
export async function POST(req:NextRequest){
 const db=supabaseAdminConfig();if(!db)return unavailable();
 try{
  if(!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))return html("<p>Pedido inválido.</p>",400);
  const bytes=Number(req.headers.get("content-length")||"0");
  if(bytes>40000)return html("<p>O comentário é demasiado longo.</p>",413);
  const reader=req.body?.getReader();if(!reader)return html("<p>Pedido inválido.</p>",400);
  const decoder=new TextDecoder();let size=0,raw="";
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>40000){await reader.cancel();return html("<p>O comentário é demasiado longo.</p>",413);}raw+=decoder.decode(value,{stream:true});}
  const data=new URLSearchParams(raw+decoder.decode());
  const t=data.get("t");if(!validToken(t))return expired();
  const service=data.get("service")||"",trip=data.get("trip")||"",liked=(data.get("liked")||"").trim(),improvement=(data.get("improvement")||"").trim();
  if(!/^[1-5]$/.test(service)||!/^[1-5]$/.test(trip)||liked.length>1500||improvement.length>1500)return html("<p>Revê as notas e os comentários e volta a enviar.</p>",400);
  const pilot=data.get("teste")==="1";
  const ok=await rpc<boolean>(db,pilot?"crm_post_trip_pilot_answer":"crm_post_trip_answer",{p_hash:tokenHash(t),p_service:Number(service),p_trip:Number(trip),p_liked:liked,p_improvement:improvement,p_contact:data.get("contact")==="yes"});
  if(ok&&!pilot&&(Number(service)<=2||Number(trip)<=2||data.get("contact")==="yes"))after(notifyPostTripFollowup);
  return ok?html(pilot?'<p>Obrigado! A resposta de teste ficou guardada. No CRM, abre a ficha da reserva e vai a Acompanhamento → Pós-viagem → Teste interno.</p>':`<p>Obrigado! O teu feedback ficou registado em privado.</p><p><a href="${profile}">Deixar uma avaliação pública no Trustpilot</a></p>`):expired();
 }catch{return unavailable();}
}
