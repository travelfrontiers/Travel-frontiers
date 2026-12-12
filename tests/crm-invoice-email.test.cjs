const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {createHash} = require("node:crypto");
const {test} = require("node:test");
const ts = require("typescript");
const {simpleParser} = require("mailparser");

const id = suffix => "dfdbb4d7-7d58-4d9d-9e90-d5aa206cae" + suffix;
const [tripId,clientId,otherId,invoiceId,storageId] = ["d1","d2","d3","d4","d5"].map(id);
const trip = {id:tripId,client_id:clientId,destination:"Açores",reference:"TF-123",archived_at:null,status:"confirmed"};
const client = {id:clientId,full_name:"Cliente de teste",email:"billing@example.test",language:"pt"};
const other = {id:otherId,full_name:"Outro cliente",email:"other@example.test",language:"pt"};
const pdf = Buffer.from("%PDF-1.4\n%%EOF");
const secondPdf = Buffer.from("%PDF-1.4\nSecond fixture\n%%EOF");
const invoice = {id:invoiceId,trip_id:tripId,invoice_client_id:clientId,drive_file_id:"nas_"+storageId,
  mime_type:"application/pdf",file_name:"Fatura.pdf",invoice_sha256:createHash("sha256").update(pdf).digest("hex")};
const captured=[];
const notes=[];
const mocks = {
  "@/lib/crm-api":{isAuthorizedStudioUser:async request=>request.headers.get("authorization")==="Bearer local-test",supabaseAdminConfig:()=>({url:"https://db.example.test",headers:{"Content-Type":"application/json"}})},
  "@/lib/crm-mailbox":{
    mailBodyLimit:24000,
    smtpTransport:()=>({user:"office@example.test",smtp:{sendMail:async ({raw,envelope})=>{captured.push(await simpleParser(raw));return {accepted:envelope.to};},close(){}}}),
    archiveSentMessage:async()=>true,
  },
};
const nativeLoad=Module._load;
Module._load=function(specifier,...args){
  if (Object.hasOwn(mocks,specifier)) return mocks[specifier];
  if (specifier.startsWith("@/")) specifier=path.join(process.cwd(),"src",specifier.slice(2));
  return nativeLoad.call(this,specifier,...args);
};
require.extensions[".ts"]=(module,filename)=>module._compile(
  ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename);

const response=value=>Response.json(value);
let stored=null;
const existingPDF = {id:id("dd"),trip_id:tripId,drive_file_id:"nas_"+id("de"),file_name:"Documento já guardado.pdf",mime_type:"application/pdf",invoice_client_id:null,invoice_sha256:null};
let classifications=0;
global.fetch=async (url,options)=>{
 const u=new URL(url),q=u.searchParams,name=u.pathname.split("/").at(-1);
 if(u.hostname==="test.tail.ts.net"){
  if(name===storageId)return new Response(pdf,{headers:{"Content-Type":"application/pdf"}});
  if(name===existingPDF.drive_file_id.slice(4))return new Response(secondPdf,{headers:{"Content-Type":"application/pdf"}});
  return new Response(null,{status:404});
 }
 switch(name){
  case "crm_trips": return response(q.get("id")==="eq."+tripId?[trip]:[]);
  case "crm_clients": return response([client,other].filter(c=>q.get("id")==="eq."+c.id));
  case "crm_trip_clients":return response([{client:other}]);
  case "crm_drive_files":
   if (q.get("id")==="eq."+existingPDF.id) {
    if (q.get("trip_id")!=="eq."+tripId||(q.has("drive_file_id")&&q.get("drive_file_id")!=="eq."+existingPDF.drive_file_id)||
      (q.get("invoice_client_id")?.startsWith("eq.")&&q.get("invoice_client_id")!=="eq."+existingPDF.invoice_client_id)) return response([]);
    if (options?.method==="PATCH") {
     assert.equal(q.get("invoice_client_id"),"is.null");
     classifications++;
     Object.assign(existingPDF,JSON.parse(options.body));
    }
    return response([existingPDF]);
   }
   if (q.get("invoice_client_id")==="not.is.null"&&!q.get("invoice_sha256")&&q.get("trip_id")==="eq."+tripId)
    return response(existingPDF.invoice_client_id?[existingPDF]:[]);
   if (options?.method==="POST") {stored={id:invoiceId,...JSON.parse(options.body)};return response([stored]);}
   if (q.get("drive_file_id"))return response(stored&&q.get("drive_file_id")==="eq."+stored.drive_file_id?[stored]:[]);
   if (q.get("invoice_sha256"))return response([]);
   return response(q.get("trip_id")==="eq."+tripId&&q.get("invoice_client_id")==="eq."+clientId&&q.get("id")==="eq."+invoiceId?[invoice]:[]);
  case "crm_reassign_invoice_client":{
   const data=JSON.parse(options.body);
   if(data.p_file_id!==invoice.id||data.p_trip_id!==tripId)return Response.json({message:"invoice_document_not_found"},{status:400});
   if(data.p_expected_client_id!==invoice.invoice_client_id)return Response.json({message:"invoice_assignment_changed"},{status:400});
   if(data.p_client_id!==otherId)return Response.json({message:"invoice_client_not_linked"},{status:400});
   return response({...invoice,invoice_client_id:otherId});
  }
  case "crm_begin_email_send":notes.push(JSON.parse(options.body));return response(true);
  case "crm_finish_email_send":return response({});
  case "crm_emails":return response([]);
  case "crm_trip_finance_overview":case "crm_trip_services":return response([]);
  default:throw Error("Unexpected request "+u.pathname);
 }
};
const {POST}=require("../src/app/api/crm/email/route.ts");
const {NextRequest}=require("next/server");
const {POST:markInvoice,GET:listInvoices,PATCH:reassignInvoice}=require("../src/app/api/crm/invoices/route.ts");
const {POST:nasPost}=require("../src/app/api/crm/nas/route.ts");
const {signNasTicket,verifyNasTicket}=require("../src/lib/crm-nas-storage.ts");
const {invoiceMessage}=require("../src/lib/crm-invoice-template.ts");
const {sendInvoiceBatch,unsentInvoiceFiles}=require("../src/lib/crm-invoice-delivery.ts");

function send(changes={},content=pdf,authenticated=true){
 const form=new FormData();
 const values={scope:"trip",id:tripId,template:"invoice",to:client.email,invoice_client_id:clientId,invoice_id:invoiceId,
  operation_id:id("d6"),...invoiceMessage(client.full_name,trip.destination,trip.reference),...changes};
 for(const [key,value] of Object.entries(values))form.set(key,value);
 form.set("file_invoice",new File([content],"nome-enviado-pelo-browser.pdf",{type:"application/pdf"}));
 return POST(new Request("https://crm.example.test/api/crm/email",{method:"POST",headers:authenticated?{Authorization:"Bearer local-test"}:{},body:form}));
}

test("the invoice route signs and finalizes an upload bound to its trip and owner",async()=>{
 const key="12".repeat(32);
 process.env.CRM_NAS_SIGNING_KEY=key;
 process.env.CRM_NAS_URL="https://test.tail.ts.net";
 process.env.CRM_NAS_WRITE_ENABLED="true";
 const nas = body=>nasPost(new Request("https://crm.example.test/api/crm/nas",{method:"POST",headers:{Authorization:"Bearer local-test"},body:JSON.stringify(body)}));
 const metadata={action:"upload",tripId,name:"Fatura.pdf",type:"application/pdf",size:pdf.length,sha256:invoice.invoice_sha256};
 assert.equal((await nas({...metadata,invoiceClientId:id("df")})).status,409);
 const grant=await (await nas({...metadata,invoiceClientId:clientId})).json();
 const claims=verifyNasTicket(key,grant.association,"associate");
 assert.equal(claims.tripId,tripId);assert.equal(claims.invoiceClientId,clientId);
 const receipt = hash=>signNasTicket(key,{op:"receipt",id:claims.id,type:metadata.type,size:metadata.size,sha256:hash});
 assert.equal((await nas({action:"finalize",association:grant.association,receipt:receipt("ab".repeat(32))})).status,400);
 const saved=await nas({action:"finalize",association:grant.association,receipt:receipt(metadata.sha256)});
 assert.equal(saved.status,201);assert.equal(stored.invoice_client_id,clientId);assert.equal(stored.trip_id,tripId);
 assert.equal(stored.invoice_sha256,metadata.sha256);
});

test("rejects unauthorized send, wrong client/trip, substituted PDF and changed preview before SMTP",async()=>{
 assert.equal((await send({},pdf,false)).status,401);
 assert.equal((await send({to:other.email})).status,409);
 assert.equal((await send({to:other.email,invoice_client_id:otherId})).status,404);
 assert.equal((await send({id:id("de")})).status,404);
 assert.equal((await send({},Buffer.from("%PDF-1.4\nwrong"))).status,409);
 assert.equal((await send({body:"Texto diferente"})).status,409);
 assert.equal((await send({copy_agency:"true"})).status,400);
 assert.equal(captured.length,0);
});

test("confirmed invoice produces one email with the PDF and the existing inline signature",async()=>{
 const reply=await send();
 assert.equal(reply.status,200);
 assert.equal((await reply.json()).sent,true);
 assert.equal(captured.length,1);
 const [mail]=captured;
 assert.deepEqual(mail.to.value.map(v=>v.address),[client.email]);
 assert.equal(mail.subject,"Fatura da viagem | Açores · TF-123");
 assert.match(mail.text,/Segue em anexo a fatura referente à tua viagem/);
 assert.match(mail.text,/Obrigado,\r?\nTiago\r?\n/);
 assert.match(mail.text,/Tiago Ferreira · Travel Frontiers · GupiTravel/);
 assert.equal(mail.attachments.length,2);
 const attachedPdf=mail.attachments.find(item=>item.contentType==="application/pdf");
 assert.equal(attachedPdf.filename,invoice.file_name);
 assert.deepEqual(attachedPdf.content,pdf);
 const signature=mail.attachments.find(item=>item.contentDisposition==="inline");
 assert.ok(signature.cid?.startsWith("tf-signature-"));
 assert.deepEqual(signature.content,fs.readFileSync("public/email-signature-inline.jpg"));
 assert.equal(notes[0].p_message.client_id,clientId);
 assert.equal(notes[0].p_message.attachments[0].invoice_id,invoiceId);
});

test("an existing trip PDF is marked in place and appears in billing, without another upload",async()=>{
 const mark=(override={})=>markInvoice(new Request("https://crm.example.test/api/crm/invoices",{method:"POST",
   headers:{Authorization:"Bearer local-test"},body:JSON.stringify({tripId,clientId,fileId:existingPDF.id,storageId:existingPDF.drive_file_id,sha256:invoice.invoice_sha256,...override})}));
 assert.equal((await mark({clientId:id("df")})).status,409);
 assert.equal((await mark({storageId:"nas_"+storageId})).status,404);
 assert.equal(classifications,0);
 const result=await mark();
 assert.equal(result.status,200);
 const file=(await result.json()).file;
 assert.equal(file.id,existingPDF.id);
 assert.equal(file.drive_file_id,existingPDF.drive_file_id);
 assert.equal(file.invoice_client_id,clientId);
 assert.equal((await mark()).status,200);
 assert.equal((await mark({clientId:otherId})).status,409);
 assert.equal(classifications,1);
 const listing=await listInvoices(new NextRequest("https://crm.example.test/api/crm/invoices?trip_id="+tripId,{headers:{Authorization:"Bearer local-test"}}));
 assert.equal(listing.status,200);
 const [entry]=(await listing.json()).files;
 assert.equal(entry.id,existingPDF.id);
 assert.equal(entry.clientId,clientId);
});

test("bulk confirmation sends a separate signed email and the correct PDF to each customer",async()=>{
 existingPDF.invoice_client_id=other.id;
 existingPDF.invoice_sha256=createHash("sha256").update(secondPdf).digest("hex");
 const asDelivery=(owner,file)=>({invoiceId:file.id,storageId:file.drive_file_id,filename:file.file_name,
  clientId:owner.id,clientName:owner.full_name,recipient:owner.email,message:invoiceMessage(owner.full_name,trip.destination,trip.reference)});
 const first=asDelivery(client,invoice), second=asDelivery(other,existingPDF);
 const steps=[],sentBefore=captured.length,requests=[];
 const fetchCrm=async (url,options)=>{
  if(url==="/api/crm/nas"){
   const input=JSON.parse(options.body),record=[invoice,existingPDF].find(file=>file.drive_file_id===input.fileId);
   if(!record)return Response.json({error:"PDF indisponível."},{status:404});
   return Response.json({url:"https://test.tail.ts.net/v1/files/"+record.drive_file_id.slice(4),ticket:"fixture",name:record.file_name,type:"application/pdf"});
  }
  assert.equal(url,"/api/crm/email");
  requests.push(options.body.get("to"));
  const request=new Request("https://crm.example.test"+url,{...options,headers:{Authorization:"Bearer local-test"}});
  return POST(request);
 };
 const results=await sendInvoiceBatch(fetchCrm,tripId,[first,first,second],(done,total)=>steps.push([done,total]));
 assert.deepEqual(results.map(item=>item.state),["sent","sent"]);
 assert.deepEqual(requests,[client.email,other.email]);
 assert.deepEqual(steps,[[0,2],[1,2],[2,2]]);
 const mails=captured.slice(sentBefore);
 assert.equal(mails.length,2);
 for(const [index,content] of [pdf,secondPdf].entries()){
  const mail=mails[index];
  assert.deepEqual(mail.to.value.map(v=>v.address),[requests[index]]);
  assert.equal(mail.cc,undefined);
  assert.match(mail.text,/Obrigado,\r?\nTiago\r?\n/);
  assert.equal(mail.attachments.filter(item=>item.contentType==="application/pdf").length,1);
  assert.deepEqual(mail.attachments.find(item=>item.contentType==="application/pdf").content,content);
  assert.ok(mail.attachments.some(item=>item.cid?.startsWith("tf-signature-")));
 }
});

test("bulk distinguishes known failure and uncertain send and continues without retrying",async()=>{
 const entries=[invoice,existingPDF,{...invoice,id:id("df")}].map((file,index)=>({invoiceId:file.id,
  storageId:index===0?"nas_"+id("db"):file.drive_file_id,filename:file.file_name,clientId:client.id,clientName:client.full_name,
  recipient:client.email,message:invoiceMessage(client.full_name,trip.destination,trip.reference)}));
 const posts=[];
 const results=await sendInvoiceBatch(async (url,options)=>{
  if(url==="/api/crm/nas"){
   const input=JSON.parse(options.body);
   if(input.fileId===entries[0].storageId)return Response.json({error:"PDF indisponível."},{status:404});
   return Response.json({url:"https://test.tail.ts.net/v1/files/"+input.fileId.slice(4),ticket:"fixture",name:"Fatura.pdf",type:"application/pdf"});
  }
  posts.push(options.body.get("invoice_id"));
  if(posts.length===1)throw new TypeError("Connection closed");
  return Response.json({sent:true,archived:true});
 },tripId,entries);
 assert.deepEqual(results.map(item=>item.state),["failed","uncertain","sent"]);
 assert.deepEqual(posts,[entries[1].invoiceId,entries[2].invoiceId]);
});

test("send all only prepares previously unsent, eligible invoices for the whole trip",()=>{
 const files=[
  {id:"visible",latest:null,eligible:true},
  {id:"outside-filter",latest:null,eligible:true},
  {id:"missing-email",latest:null,eligible:false},
  {id:"protected",latest:null,eligible:false},
  ...["sent","uncertain","sending","failed"].map(state=>({id:state,latest:{state},eligible:true})),
 ];
 const before=captured.length;
 const candidates=unsentInvoiceFiles(files,file=>file.eligible);
 assert.deepEqual(candidates.map(file=>file.id),["visible","outside-filter"]);
 assert.equal(captured.length,before);
 assert.deepEqual(unsentInvoiceFiles(files,()=>false),[]);
});

test("reassignment validates the trip, current association and target; same PDF stays in the NAS",async()=>{
 const patch=(override={},authorized=true)=>reassignInvoice(new Request("https://crm.example.test/api/crm/invoices",{method:"PATCH",
   headers:authorized?{Authorization:"Bearer local-test"}:{},body:JSON.stringify({
    tripId,fileId:invoiceId,expectedClientId:clientId,clientId:otherId,...override,
   })}));
 assert.equal((await patch({},false)).status,401);
 assert.equal((await patch({clientId:""})).status,400);
 assert.equal((await patch({tripId:id("df")})).status,404);
 assert.equal((await patch({expectedClientId:otherId})).status,409);
 assert.equal((await patch({clientId:id("df")})).status,409);
 const reply=await patch();
 assert.equal(reply.status,200);
 const file=(await reply.json()).file;
 assert.equal(file.id,invoiceId);
 assert.equal(file.drive_file_id,invoice.drive_file_id);
 assert.equal(file.invoice_sha256,invoice.invoice_sha256);
 assert.equal(file.invoice_client_id,otherId);
});
