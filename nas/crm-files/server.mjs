import http from 'node:http';
import { createHmac, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { mkdir, open, link, unlink, stat, lstat, readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, extname } from 'node:path';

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
const objects=join(root,'.objects'), folders=join(root,'.folders');
for(const directory of [objects,folders,join(root,'Viagens'),join(root,'Clientes')]) await ensureDirectory(directory);
async function ensureDirectory(directory){await mkdir(directory,{recursive:true,mode:0o700});const info=await lstat(directory);if(!info.isDirectory()||info.isSymbolicLink())throw Error('unsafe_directory');}
function segment(value, fallback, bytes=140){let s=String(value||'').normalize('NFC').replace(/[\\/\u0000-\u001f\u007f:*?"<>|]/g,'-').replace(/^[. ]+|[. ]+$/g,'').trim();while(Buffer.byteLength(s)>bytes)s=Array.from(s).slice(0,-1).join('');return s||fallback;}
function metadata(c){if(!c.scope&&!c.entity&&!c.label&&!c.name)return null;if(!['trip','client'].includes(c.scope)||typeof c.entity!=='string'||!uuid.test(c.entity)||typeof c.label!=='string'||typeof c.name!=='string')throw Error('invalid_metadata');return {scope:c.scope,entity:c.entity.toLowerCase(),label:segment(c.label,c.scope==='trip'?'Viagem':'Cliente'),name:segment(c.name,'Documento',190)};}
async function sourcePath(id){for(const path of [join(objects,id),join(root,id)]){try{const info=await lstat(path);if(!info.isFile()||info.isSymbolicLink())throw Error('unsafe_file');return path;}catch(e){if(e.code!=='ENOENT')throw e;}}throw Object.assign(Error('not_found'),{code:'ENOENT'});}
// Folder mapping is stable even if the CRM title or reservation reference changes later.
let folderQueue=Promise.resolve();
function folderFor(meta){const task=folderQueue.then(async()=>{const parent=join(root,meta.scope==='trip'?'Viagens':'Clientes');await ensureDirectory(parent);const mapping=join(folders,meta.scope+'-'+meta.entity+'.json');let label;try{label=JSON.parse(await readFile(mapping,'utf8')).label;if(typeof label!=='string'||segment(label,'',220)!==label)throw Error('unsafe_mapping');}catch(e){if(e.code!=='ENOENT')throw e;for(const candidate of [meta.label,meta.label+' ['+meta.entity.slice(0,8)+']',meta.label+' ['+meta.entity+']']){try{await mkdir(join(parent,candidate),{mode:0o700});label=candidate;break;}catch(e){if(e.code!=='EEXIST')throw e;}}if(!label)throw Error('folder_conflict');const handle=await open(mapping,'wx',0o600);try{await handle.writeFile(JSON.stringify({label}));await handle.sync();}finally{await handle.close();}}const dir=join(parent,label);await ensureDirectory(dir);return dir;});folderQueue=task.catch(()=>{});return task;}
async function organizeFile(file,id,meta,type){const dir=await folderFor(meta);const extensions={'application/pdf':'.pdf','image/jpeg':'.jpg','image/png':'.png'};const ext=extname(meta.name);const name=ext?meta.name:meta.name+extensions[type];const suffix=extname(name),base=name.slice(0,name.length-suffix.length);const source=await lstat(file);for(const candidate of [name,base+' ('+id.slice(0,8)+')'+suffix,base+' ('+id+')'+suffix]){const destination=join(dir,candidate);try{await link(file,destination);return;}catch(e){if(e.code!=='EEXIST')throw e;const existing=await lstat(destination);if(existing.isFile()&&!existing.isSymbolicLink()&&existing.ino===source.ino&&existing.dev===source.dev)return;}}throw Error('filename_conflict');}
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
    res.setHeader('Access-Control-Allow-Methods','GET, PUT, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network','true');
  }
  if(req.method==='OPTIONS') {res.writeHead(204);return res.end();}
  if(req.method==='GET' && req.url==='/health')return json(res,200,{status:'ok',service:'tf-crm-files',layout:2});
  const match=/^\/v1\/files\/([a-f0-9-]+)$/i.exec(req.url || '');
  if(!match || !uuid.test(match[1]))return json(res,404,{error:'not_found'});
  const id=match[1].toLowerCase();
  const op=req.method==='PUT'?'upload':req.method==='GET'?'read':req.method==='POST'?'organize':null;
  if(!op)return json(res,405,{error:'method_not_allowed'});
  const c=ticket(req,op,id);
  if(!c)return json(res,401,{error:'invalid_ticket'});
  let meta;try{meta=metadata(c);}catch{return json(res,400,{error:'invalid_metadata'});}
  if(op==='organize'){
    if(!meta||!types.has(c.type))return json(res,400,{error:'invalid_metadata'});
    try{const source=await sourcePath(id);await organizeFile(source,id,meta,c.type);return json(res,200,{organized:true});}catch(e){return json(res,e.code==='ENOENT'?404:500,{error:e.code==='ENOENT'?'not_found':'organization_failed'});}
  }
  if(op==='read'){
    if(!types.has(c.type))return json(res,400,{error:'invalid_type'});
    try{
      const file=await sourcePath(id);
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
  const file=join(meta?objects:root,id);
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
    // Reject an existing ID even if the previous version stored it in the legacy directory.
    try{await sourcePath(id);throw Object.assign(Error('file_exists'),{code:'EEXIST'});}catch(e){if(e.code!=='ENOENT')throw e;}
    await link(tmp,file);
    if(meta){try{await organizeFile(file,id,meta,c.type);}catch(e){await unlink(file).catch(()=>{});throw e;}}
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
