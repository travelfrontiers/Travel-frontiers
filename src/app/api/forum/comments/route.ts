import {after} from "next/server";
import {allowed,allowedPost,body,config,origin,peer,preflight,result,secretHash,throttle,validPost} from "@/lib/forum-engagement";
import {notifyForumComment} from "@/lib/crm-operations-telegram";
export const runtime="nodejs";
export const OPTIONS=preflight;
const receiver="https://formspree.io/f/mwveqvbl";
const value=(v:unknown)=>typeof v==="string"?v.trim():"";
export async function POST(req:Request){
 if(!allowed(req))return result(req,{},403);
 const cfg=config();if(!cfg)return result(req,{fallback:true},503);
 const intake=await body(req),ip=peer(req,cfg.key),id=intake?.postId;
 if(!intake||!validPost(id))return result(req,{error:"invalid"},400);
 if(value(intake._gotcha))return result(req,{error:"invalid"},400);
 const name=value(intake.name),email=value(intake.email),comment=value(intake.comment);
 if(name.length<2||name.length>100||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||comment.length<3||comment.length>2500)
  return result(req,{error:"invalid"},400);
 if(!ip)return result(req,{fallback:true},503);
 try{
  if(!await allowedPost(id))return result(req,{error:"not_found"},404);
  const duplicate=secretHash(cfg.key,"forum-comment-v1",JSON.stringify([id,email.toLowerCase(),comment]));
  const slot=await throttle(cfg,"comment",ip,duplicate);
  if(slot==="duplicate")return result(req,{error:"duplicate"},409);
  if(slot!=="ok")return result(req,{error:"limited"},429);
 }catch{return result(req,{fallback:true},503);}
 try{
  const form=new URLSearchParams({name,email,comment,postId:id,subject:"Travel Frontiers · Comentário no Fórum"});
  const upstream=await fetch(receiver,{method:"POST",body:form,headers:{accept:"application/json",referer:origin+"/forum/"},
   redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
  const status=await upstream.json().catch(()=>null);
  if(!upstream.ok||status?.ok!==true)return result(req,{error:"form_rejected"},502);
  after(()=>notifyForumComment(id));
  return result(req,{accepted:true});
 }catch{return result(req,{error:"delivery_uncertain"},502);}
}
