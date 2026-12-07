import {rpc} from "@/lib/crm-office-api";
import {allowed,allowedPost,body,config,existingVote,newVote,peer,preflight,result,secretHash,throttle,validPost} from "@/lib/forum-engagement";
export const runtime="nodejs";
export const OPTIONS=preflight;
type Vote={liked:boolean;count:number};

export async function GET(req:Request){
 if(!allowed(req))return result(req,{},403);
 const id=new URL(req.url).searchParams.get("id"),cfg=config();
 if(!validPost(id))return result(req,{error:"invalid"},400);
 if(!cfg)return result(req,{error:"unavailable"},503);
 try{
  if(!await allowedPost(id))return result(req,{error:"not_found"},404);
  const voter=existingVote(req,cfg.key);
  const state=await rpc<Vote>(cfg.db,"tf_forum_read_likes",{p_post:id,p_voter:voter?secretHash(cfg.key,"forum-vote-v1",voter):null});
  return result(req,state);
 }catch{return result(req,{error:"unavailable"},503);}
}
export async function POST(req:Request){
 if(!allowed(req))return result(req,{},403);
 const cfg=config();if(!cfg)return result(req,{error:"unavailable"},503);
 const data=await body(req,1024), ip=peer(req,cfg.key);
 const id=data?.id;
 if(!data||!validPost(id)||typeof data.liked!=="boolean")return result(req,{error:"invalid"},400);
 if(!ip)return result(req,{error:"unavailable"},503);
 try{
  if(!await allowedPost(id))return result(req,{error:"not_found"},404);
  const cur=existingVote(req,cfg.key), fresh=cur?null:newVote(cfg.key);
  const voter=secretHash(cfg.key,"forum-vote-v1",cur??fresh!.id);
  if(await throttle(cfg,"like",ip,voter)!=="ok")return result(req,{error:"limited"},429);
  const state=await rpc<Vote>(cfg.db,"tf_forum_set_like",{p_post:id,p_voter:voter,p_liked:data.liked});
  return result(req,state,200,fresh?.signed);
 }catch{return result(req,{error:"unavailable"},503);}
}
