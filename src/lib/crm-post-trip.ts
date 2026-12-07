import {createHash,createHmac} from "node:crypto";

export const profile="https://www.trustpilot.com/review/travelfrontiers.pt";
export const form="https://promo.travelfrontiers.pt/api/crm/post-trip/feedback";
export const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export const tokenHash=(token:string)=>createHash("sha256").update(token).digest("hex");
export const validToken=(token:unknown):token is string=>typeof token==="string"&&/^[a-f0-9]{64}$/.test(token);
export const inviteToken=(tripId:string,expiry:string,key:string)=>createHmac("sha256",key).update("tf-post-trip-v1:"+tripId+":"+expiry).digest("hex");
export function mailFor(name:string,destination:string|null,token:string,reminder=false){
 const first=name.trim().split(/\s+/)[0]||"";
 const place=destination?.trim().replace(/[\r\n]/g," ")||"";
 const subject=reminder?"Uma última nota sobre a tua viagem":place?"Como correu a tua viagem a "+place+"?":"Como correu a tua viagem?";
 const hello=first?"Olá, "+first+"!":"Olá!";
 const intro=reminder?"Se ainda não tiveste oportunidade, gostava de saber como correu a tua viagem. Leva só um minuto.":"Agora que já voltaste, gostava de saber o que valeu mesmo a pena e o que farias de outra forma.";
 const url=form+"?t="+token;
 const text=[hello,intro,"Deixar uma avaliação pública no Trustpilot: "+profile,"Dar feedback em privado: "+url,"Obrigado por teres confiado em mim para preparar esta viagem!","Tiago Ferreira","Travel Frontiers · GupiTravel"].join("\n\n");
 const html=`<!doctype html><html lang="pt-PT"><meta charset="utf-8"><body style="margin:0;background:#fff7ed;font:16px/1.5 Arial,sans-serif;color:#17212c"><table role="presentation" width="100%" cellspacing="0"><tr><td align="center" style="padding:18px 10px"><table role="presentation" width="100%" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #fed7aa;border-top:4px solid #f97316;border-radius:16px"><tr><td style="padding:24px"><img src="https://www.travelfrontiers.pt/img/logo-newTF.png" alt="Travel Frontiers" width="72" height="79" style="border-radius:8px"><p style="font-size:12px;letter-spacing:1px;color:#9a3412"><strong>PÓS-VIAGEM</strong></p><h1 style="font-size:26px;line-height:1.16">${escapeHtml(subject)}</h1><p>${escapeHtml(hello)}</p><p>${escapeHtml(intro)}</p><div style="background:#fff7ed;border:1px solid #fed7aa;padding:16px;border-radius:12px"><p style="margin:0 0 12px">A tua avaliação pode ajudar outros viajantes a saber o que esperar da Travel Frontiers.</p><a href="${profile}" style="display:inline-block;background:#f97316;color:#251509;border-radius:24px;padding:10px 15px;text-decoration:none;font-weight:bold">Deixar uma avaliação pública</a></div><p>Preferes contar-me diretamente? O formulário demora um minuto.<br><a href="${url}" style="color:#9a3412;font-weight:bold">Dar feedback em privado</a></p><p>Obrigado por teres confiado em mim para preparar esta viagem!</p><p><strong>Tiago Ferreira</strong><br>Travel Frontiers · GupiTravel</p></td></tr></table></td></tr></table></body></html>`;
 return {subject,text,html};
}
