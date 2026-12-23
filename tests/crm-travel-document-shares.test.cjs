const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),{test}=require("node:test");
const id="12345678-1234-4123-8123-123456789abc",docId="22345678-1234-4123-8123-123456789abc",op="32345678-1234-4123-8123-123456789abc",shareId="42345678-1234-4123-8123-123456789abc";
const token="A".repeat(43),bytes=Buffer.from("%PDF-1.7 synthetic"),origin="https://synthetic.invalid";
const config={url:origin,headers:{apikey:"synthetic"}};
const doc={id:docId,trip_id:id,drive_file_id:"nas_"+docId,file_name:"Voucher synthetic.pdf",mime_type:"application/pdf",invoice_client_id:null};
const travel={id,return_date:"2027-01-31",status:"confirmed",archived_at:null};
class CrmError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const validId=v=>typeof v==="string"&&/^[a-f0-9-]{36}$/.test(v);
function load(file,{},deps={}){const mod={exports:{}};new Function("require","module","exports","fetch",ts.transpileModule(fs.readFileSync(path.join(__dirname,"../",file),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(n=>n in deps?deps[n]:require(n),mod,mod.exports,async(...args)=>fetchMock(...args));return mod.exports;}
let fetchMock,restMock;
const summary=load("src/lib/crm-travel-summary.ts",{});
const share=load("src/lib/crm-travel-document-shares.ts",{},{
 "./crm-office-api":{CrmError,uuid:validId,dateOnly:v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v},
 "./crm-email-context":{emailRest:(...args)=>restMock(...args)},
 "./crm-travel-summary":summary,
 "./studio-request":{readBounded:async stream=>Buffer.from(await new Response(stream).arrayBuffer())},
});
const row={id:shareId,trip_id:id,document_id:docId,operation_id:op,storage_id:doc.drive_file_id,role:"voucher",file_name:doc.file_name,byte_size:bytes.length,sha256:share.shareHash(bytes),token_hash:share.shareHash(token),expires_on:"2027-02-28",created_at:new Date().toISOString(),verified_at:new Date().toISOString(),revoked_at:null,purged_at:null};
const manifest=()=>{const f=new FormData();f.append("summary_document",JSON.stringify({id:shareId,token}));return f;};
test("month after return clamps end of month and works with Lisbon dates",()=>{
 assert.equal(share.expiresAfterReturn("2027-01-31"),"2027-02-28");assert.equal(share.expiresAfterReturn("2028-01-31"),"2028-02-29");assert.equal(share.expiresAfterReturn("2027-12-31"),"2028-01-31");assert.throws(()=>share.expiresAfterReturn(null));assert.equal(share.localDay(new Date("2027-07-14T23:15Z")),"2027-07-15");
});
test("prepare creates private signed PUT using exact scoped path and hash, rejects other trip/invoices",async()=>{
 let saved;
 restMock=async(_,table,q,opts)=>{if(table==="crm_trips")return [travel];if(table==="crm_drive_files")return [doc];saved=JSON.parse(opts.body);};
 fetchMock=async(url,init)=>{assert.match(url,/\/object\/upload\/sign\/crm-travel-document-shares\/[a-f0-9-]+\.pdf$/);assert.equal(init.method,"POST");assert.equal(init.headers["x-upsert"],"false");return Response.json({url:new URL(url).pathname.replace("/storage/v1","")+"?token=short-upload"});};
 const result=await share.prepareShare(config,{tripId:id,documentId:docId,operationId:op,role:"voucher",size:bytes.length,sha256:share.shareHash(bytes)});
 assert.equal(saved.token_hash,share.shareHash(result.token));assert.notEqual(saved.token_hash,result.token);assert.equal(saved.document_id,docId);assert.equal(saved.expires_on,"2027-02-28");assert.match(result.uploadUrl,/token=short-upload/);
 restMock=async(_,table)=>table==="crm_trips"?[travel]:[{...doc,invoice_client_id:op}];
 await assert.rejects(share.prepareShare(config,{tripId:id,documentId:docId,operationId:op,role:"voucher",size:bytes.length,sha256:share.shareHash(bytes)}),/não está disponível/);
});
test("server verifies uploaded immutable PDF, manifest, and source; email contains QR and clickable link",async()=>{
 let marked=false;
 restMock=async(_,table,q,opts)=>{if(table==="crm_trips")return [travel];if(table==="crm_drive_files")return [doc];if(opts?.method==="PATCH"){marked=true;return;}return [row];};
 fetchMock=async(url)=>{assert.equal(url,origin+"/storage/v1/object/authenticated/crm-travel-document-shares/"+shareId+".pdf");return new Response(bytes);};
 const shares=await share.verifySharesForEmail(config,id,op,manifest());assert.equal(shares.length,1);assert.equal(marked,true);
 const rendered=await share.renderTravelShares(shares,"pt");assert.match(rendered.html,/cid:tf-travel-/);assert.match(rendered.html,/Abrir documento/);assert.match(rendered.contactHtml,/wa\.me/);assert.match(rendered.text,/https:\/\/promo\.travelfrontiers\.pt\/api\/travel-document\//);
 assert.equal(rendered.attachments.length,1);assert.equal(rendered.attachments[0].contentType,"image/png");assert.equal(rendered.attachments[0].content.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
 fetchMock=async()=>new Response("%PDF-1.7 altered");await assert.rejects(share.verifySharesForEmail(config,id,op,manifest()),/não coincide/);
 const broken=manifest();broken.append("summary_document",JSON.stringify({id:shareId,token}));assert.throws(()=>share.parseShareManifest(broken.getAll("summary_document")),/repetidos/);
});
test("public route only authorizes a verified emailed document; expiry, revocation, tampering and missing manifest fail closed",async()=>{
 let r={...row},current={...travel},linked=[{state:"sent",attachments:[{share_id:shareId}]}],currentDoc={...doc},signed=0;
 restMock=async(_,table,q)=>{if(table==="crm_travel_document_shares"){assert.equal(q.token_hash,"eq."+share.shareHash(token));return [r];}if(table==="crm_trips")return [current];if(table==="crm_drive_files")return [currentDoc];if(table==="crm_emails")return linked;throw Error(table);};
 fetchMock=async(url,init)=>{signed++;assert.match(url,/object\/sign\/crm-travel-document-shares/);assert.equal(JSON.parse(init.body).expiresIn,30);return Response.json({signedURL:new URL(url).pathname.replace("/storage/v1","")+"?token=short"});};
 const good=await share.publicShare(config,token);assert.match(good,/download=voucher.pdf/);
 r={...row,revoked_at:new Date().toISOString()};assert.equal(await share.publicShare(config,token),null);
 r={...row,expires_on:"2000-01-01"};assert.equal(await share.publicShare(config,token),null);
 r={...row,verified_at:null};assert.equal(await share.publicShare(config,token),null);
 r={...row};linked=[];assert.equal(await share.publicShare(config,token),null);
 linked=[{state:"sent",attachments:[{share_id:shareId}]}];current={...travel,status:"cancelled"};assert.equal(await share.publicShare(config,token),null);
 current={...travel};currentDoc={...doc,invoice_client_id:op};assert.equal(await share.publicShare(config,token),null);
 assert.equal(await share.publicShare(config,"invalid"),null);assert.equal(signed,1);
});
test("revocation patches only the requested trip share; cleanup deletes temporary copies only",async()=>{
 let patched=false;
 restMock=async(_,table,q,opts)=>{assert.equal(table,share.shareTable);assert.equal(q.trip_id,"eq."+id);assert.equal(q.id,"eq."+shareId);assert.ok(JSON.parse(opts.body).revoked_at);patched=true;return [{id:shareId}];};
 await share.revokeShare(config,id,shareId);assert.equal(patched,true);
 let purged=false;
 restMock=async(_,table,q,opts)=>{if(opts){purged=true;assert.ok(JSON.parse(opts.body).purged_at);return;}assert.equal(q.purged_at,"is.null");return [{id:shareId}];};
 fetchMock=async(url,opts)=>{assert.equal(url,origin+"/storage/v1/object/crm-travel-document-shares");assert.deepEqual(JSON.parse(opts.body),{prefixes:[shareId+".pdf"]});return Response.json([]);};
 assert.equal(await share.cleanupTravelShares(config),1);assert.equal(purged,true);
});

test("travel email: document cards precede the contact paragraph, farewell, and signature in every language",async()=>{
 const sig=load("src/lib/crm-email-signature.ts",{},{"./crm-precontract-documents":{}});
 for(const lang of ["pt","en","fr"]){
   const draft=summary.buildTravelSummary(lang,{destino:"Demo",periodo:"01/01/2027",referencia:"DEMO"},[]);
   const rendered=await share.renderTravelShares([{row,url:"https://promo.travelfrontiers.pt/api/travel-document/"+token}],lang);
   const email=sig.formatCrmEmail(draft.body,lang,null,"demo-signature",null,rendered);
   const contact={pt:"Se tiveres dúvidas",en:"If you have any questions",fr:"Si tu as des questions"}[lang];
   const signoff={pt:"Um abraço",en:"Best wishes",fr:"À bientôt"}[lang];
   for(const body of [email.html,email.text]){
     const doc=body.indexOf("https://promo.travelfrontiers.pt/api/travel-document/");
     assert.ok(doc>body.indexOf("Demo")&&doc<body.indexOf(contact),lang+" documents before contact");
     assert.ok(body.indexOf(contact)<body.indexOf("https://wa.me/")&&body.indexOf("https://wa.me/")<body.indexOf(signoff),lang+" WhatsApp before farewell");
     assert.equal((body.match(new RegExp(contact,"g"))||[]).length,1);
   }
   assert.ok(email.html.indexOf(signoff)<email.html.indexOf("cid:demo-signature"));
 }
 const custom=sig.formatCrmEmail("Informação adicional.\n\nCumprimentos,\nTiago Ferreira","pt",null,"sig",null,await share.renderTravelShares([{row,url:"https://promo.travelfrontiers.pt/api/travel-document/"+token}],"pt"));
 assert.match(custom.text,/Informação adicional\.[\s\S]*Documentos da viagem[\s\S]*Cumprimentos/);
 const plain=sig.formatCrmEmail("Texto normal","pt",null,"sig");
 assert.doesNotMatch(plain.html,/WhatsApp|Documentos da viagem/);
 const noDocs=sig.formatCrmEmail(summary.buildTravelSummary("pt",{},[]).body,"pt",null,"sig",null,await share.renderTravelShares([],"pt"));
 assert.doesNotMatch(noDocs.html,/Documentos da viagem/);
 assert.ok(noDocs.text.indexOf("https://wa.me/")<noDocs.text.indexOf("Um abraço"));
});
