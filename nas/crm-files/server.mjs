import http from 'node:http';
import { createHmac, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { mkdir, open, link, unlink, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';

const key = process.env.CRM_NAS_SIGNING_KEY || '';
const origin = process.env.CRM_ORIGIN || '';
const root = process.env.CRM_FILES_ROOT || '/data';
const max = 20 * 1024 * 1024;
const types = new Set(['application/pdf','image/jpeg','image/png']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
if (!/^[a-f0-9]{64}$/i.test(key) || !/^https:\/\/[^/]+$/.test(origin)) throw Error('Configure CRM_NAS_SIGNING_KEY and CRM_ORIGIN');
await mkdir(root,{recursive:true,mode:0o700});
// Fail at startup if the dedicated data mount is not writable by the non-root user.
const probe=join(root,'.startup-'+randomUUID());
const probeHandle=await open(probe,'wx',0o600);
await probeHandle.close();
await unlink(probe);
function sign(payload) {
  const b = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return b+'.'+createHmac('sha256',key).update(b).digest('base64url');
}
function ticket(req,operation,id) {
  const t = (req.headers.authorization || '').match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if (!t || t.length>2048) return null;
  try {
    const [b,s] = t.split('.');
    const expected = createHmac('sha256',key).update(b).digest();
    const actual = Buffer.from(s,'base64url');
    if(actual.length!==expected.length || !timingSafeEqual(expected,actual)) return null;
    const c=JSON.parse(Buffer.from(b,'base64url'));
    const now=Math.floor(Date.now()/1000);
    if(c.aud!=='tf-crm-nas' || c.op!==operation || c.id!==id || !Number.isInteger(c.exp) || c.exp<=now || c.exp>now+300) return null;
    return c;
  } catch {return null;}
}
function json(res,status,body) {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));}
function validHeader(buffer,type) {
  if(type==='application/pdf')return buffer.subarray(0,5).toString()==='%PDF-';
  if(type==='image/jpeg')return buffer.subarray(0,3).equals(Buffer.from([255,216,255]));
  return buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Vary','Origin');
  const from=req.headers.origin;
  if(from && from!==origin) return json(res,403,{error:'origin_denied'});
  if(from===origin){
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Access-Control-Allow-Methods','GET, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network','true');
  }
  if(req.method==='OPTIONS') {res.writeHead(204);return res.end();}
  if(req.method==='GET' && req.url==='/health')return json(res,200,{status:'ok',service:'tf-crm-files'});
  const match=/^\/v1\/files\/([a-f0-9-]+)$/i.exec(req.url || '');
  if(!match || !uuid.test(match[1]))return json(res,404,{error:'not_found'});
  const id=match[1].toLowerCase();
  const op=req.method==='PUT'?'upload':req.method==='GET'?'read':null;
  if(!op)return json(res,405,{error:'method_not_allowed'});
  const c=ticket(req,op,id);
  if(!c)return json(res,401,{error:'invalid_ticket'});
  const file=join(root,id);
  if(op==='read'){
    if(!types.has(c.type))return json(res,400,{error:'invalid_type'});
    try{
      const info=await stat(file);
      if(!info.isFile() || info.size>max)return json(res,404,{error:'not_found'});
      res.writeHead(200,{'Content-Type':c.type,'Content-Length':info.size,'Content-Disposition':'attachment'});
      createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    }catch{json(res,404,{error:'not_found'});}
    return;
  }
  if(!types.has(c.type)||req.headers['content-type']!==c.type||!Number.isInteger(c.size)||c.size<=0||c.size>max)
    return json(res,400,{error:'invalid_upload'});
  if(req.headers['content-length'] && Number(req.headers['content-length'])!==c.size)
    return json(res,400,{error:'size_mismatch'});
  const tmp=join(root,'.upload-'+randomUUID());
  let handle, size=0, head=Buffer.alloc(0);
  const hash=createHash('sha256');
  try{
    handle=await open(tmp,'wx',0o600);
    for await(const chunk of req){
      size+=chunk.length;
      if(size>c.size||size>max)throw Error('size_mismatch');
      if(head.length<8)head=Buffer.concat([head,chunk.subarray(0,8-head.length)]);
      hash.update(chunk);
      await handle.writeFile(chunk);
    }
    if(size!==c.size||!validHeader(head,c.type))throw Error('invalid_content');
    await handle.sync();await handle.close();handle=null;
    await link(tmp,file);
    const sha256=hash.digest('hex');
    return json(res,201,{id,size,sha256,receipt:sign({aud:'tf-crm-nas',op:'receipt',id,size,type:c.type,sha256,exp:Math.floor(Date.now()/1000)+300})});
  }catch(e){
    const conflict=e?.code==='EEXIST';
    const invalid=['size_mismatch','invalid_content'].includes(e?.message);
    if(!res.destroyed)json(res,conflict?409:invalid?400:500,{error:conflict?'file_exists':invalid?e.message:'storage_error'});
  }finally{if(handle)await handle.close().catch(()=>{});await unlink(tmp).catch(()=>{});}
});
server.requestTimeout=120000;
server.headersTimeout=15000;
server.listen(8080,'0.0.0.0');
