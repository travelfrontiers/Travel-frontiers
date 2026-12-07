import {createHmac,createHash,timingSafeEqual} from "node:crypto";
import {authorizedTelegramCommand} from "@/lib/crm-operations-engine.mjs";
import {claimCommand,releaseCommand,operationsCommandText} from "@/lib/crm-operations";
import type {supabaseAdminConfig} from "@/lib/crm-api";
type Config=NonNullable<ReturnType<typeof supabaseAdminConfig>>;
const webhook="https://promo.travelfrontiers.pt/api/crm/automation/telegram";
const commands=[
 {command:"today",description:"Ações para hoje e em atraso"},
 {command:"week",description:"Próximos 7 dias"},
 {command:"payments",description:"Pagamentos pendentes"},
 {command:"commissions",description:"Comissões a rever"},
 {command:"help",description:"Comandos disponíveis"}
];
const help="<b>Travel Frontiers Assistant</b>\n\n/today — ações para hoje e em atraso\n/week — próximos 7 dias\n/payments — pagamentos pendentes\n/commissions — comissões a rever\n\nConsultas em tempo real, sem alterar fichas nem contactar clientes.";
function config(){
 const token=process.env.CRM_OPERATIONS_BOT_TOKEN?.trim(),chat=process.env.CRM_OPERATIONS_CHAT_ID?.trim(),key=process.env.CRM_OPERATIONS_READ_KEY;
 if(!token||!/^\d+:[A-Za-z0-9_-]+$/.test(token)||!chat||!/^[1-9]\d{0,15}$/.test(chat)||!key||key.length<32)return null;
 return {token,chat,secret:createHmac("sha256",key).update("tf-telegram-webhook-v1:"+token).digest("hex")};
}
async function telegram(token:string,method:string,body:unknown){
 const r=await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(10000)});
 const result=await r.json().catch(()=>({})) as {ok?:boolean;result?:unknown};
 if(!r.ok||result.ok!==true)throw Object.assign(Error("telegram_request"),{rejected:r.status>=400&&r.status<500&&result.ok===false});
 return result.result;
}
export async function ensureOperationsWebhook(){
 const c=config();if(!c)return "not_configured";
 try{
  const info=await telegram(c.token,"getWebhookInfo",{}) as {url?:string};
  if(typeof info?.url!=="string")return "setup_failed";
  if(info.url&&info.url!==webhook)return "existing_webhook_not_changed";
  // Same endpoint may be refreshed after a key rotation; never overwrite another service.
  await telegram(c.token,"setWebhook",{url:webhook,secret_token:c.secret,allowed_updates:["message"],max_connections:1,drop_pending_updates:false});
  await telegram(c.token,"setMyCommands",{commands,scope:{type:"chat",chat_id:Number(c.chat)}});
  return "ready";
 }catch{return "setup_failed";}
}
export function telegramRequestAuthorized(request:Request){
 const c=config(),supplied=request.headers.get("x-telegram-bot-api-secret-token")||"";
 if(!c||supplied.length!==c.secret.length)return false;
 return timingSafeEqual(createHash("sha256").update(supplied).digest(),createHash("sha256").update(c.secret).digest());
}
export async function handleOperationsTelegram(db:Config,update:unknown){
 const c=config();if(!c)return {ignored:true};
 const command=authorizedTelegramCommand(update,c.chat,Math.floor(Date.now()/1000));
 if(!command)return {ignored:true};
 const id=createHash("sha256").update(c.token.split(":")[0]+":"+String((update as {update_id:number}).update_id)).digest("hex").slice(0,32);
 const message=command==="start"||command==="help"?help:await operationsCommandText(db,command as "today"|"week"|"payments"|"commissions");
 if(!await claimCommand(db,id))return {duplicate:true};
 try{
  await telegram(c.token,"sendMessage",{chat_id:c.chat,text:message,parse_mode:"HTML",link_preview_options:{is_disabled:true}});
  return {sent:true};
 }catch(e){
  if((e as {rejected?:boolean}).rejected===true){await releaseCommand(db,id);throw Error("telegram_rejected");}
  // Unknown delivery outcome: do not send a duplicate response.
  return {uncertain:true};
 }
}

export async function notifyPostTripFollowup(){
 const c=config();if(!c)return;
 try{
  await telegram(c.token,"sendMessage",{chat_id:Number(c.chat),text:"Uma resposta ao pós-viagem precisa de atenção. Vê a tarefa «Dar seguimento ao feedback pós-viagem» no CRM."});
 }catch{console.error("Post-trip Telegram notification failed");}
}

// Do not forward the visitor's name, address or message text to Telegram.
export async function notifyForumComment(postId:string){
 const c=config();
 if(!c||!(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(postId)))return;
 const url="https://www.travelfrontiers.pt/forum/post.html?id="+encodeURIComponent(postId);
 try{
  await telegram(c.token,"sendMessage",{chat_id:Number(c.chat),text:"Novo comentário no Fórum Travel Frontiers, a aguardar moderação. Consulta a submissão no Formspree.\n"+url,link_preview_options:{is_disabled:true}});
 }catch{console.error("Forum Telegram notification failed");}
}
