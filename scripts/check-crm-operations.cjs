const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const base=require("node:path").resolve(__dirname, "..") + "/";
const modules = new Map();
let calls=[], mails=0, lastMail, mailFails=false, authorized=true, reply={ok:true,status:200,data:{}};
const renewalMails=[];
const env={SUPABASE_SECRET_KEY:"synthetic-only",CRM_SMTP_HOST:"example.invalid",CRM_SMTP_USER:"synthetic@example.invalid",CRM_SMTP_PASSWORD:"synthetic",CRM_NOTIFICATION_TO:"synthetic@example.invalid",CRON_SECRET:"synthetic-cron",VERCEL_ENV:"production"};
function load(path){
 if(modules.has(path)) return modules.get(path).exports;
 const output=ts.transpileModule(fs.readFileSync(base+path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const mod={exports:{}};
 modules.set(path,mod);
 const req=(name)=>{
  if(name==="next/server")return {NextResponse:{json:(data,options={})=>({status:options.status||200,body:data,headers:options.headers})}};
  if(name==="@/lib/crm-api")return {isAuthorizedStudioUser:async()=>authorized,supabaseAdminConfig:()=>({url:"https://db.example.invalid",headers:{apikey:"synthetic"}})};
  if(name==="nodemailer")return {createTransport:()=>({sendMail:async(mail)=>{mails++;lastMail=mail;if(mailFails)throw Error("synthetic SMTP failure");}})};
  if(name==="@/lib/crm-mailbox")return {smtpTransport:()=>({user:"sender@example.invalid",smtp:{
   sendMail:async(mail)=>{renewalMails.push(mail);return {accepted:[mail.to],rejected:[]};},close(){},
  }})};
  if(name.startsWith("@/"))return load("src/"+name.slice(2)+".ts");
  if(name.startsWith("."))return load(require("node:path").posix.join(require("node:path").posix.dirname(path),name)+".ts");
  return require(name);
 };
 new Function("require","module","exports","fetch","process",output)(req,mod,mod.exports,async(url,init={})=>{calls.push({url,init});return typeof reply==="function"?reply(url,init):{ok:reply.ok,status:reply.status,headers:new Headers(reply.headers),json:async()=>reply.data,text:async()=>reply.status===204?"":JSON.stringify(reply.data)};},{env,cwd:process.cwd});
 return mod.exports;
}
const id="12345678-1234-4123-8123-123456789abc";
const request=(body,headers={})=>({nextUrl:new URL("https://crm.invalid/api/crm"),json:async()=>body,text:async()=>JSON.stringify(body),headers:new Headers(headers)});
(async()=>{
 const trips=load("src/app/api/crm/trips/[id]/route.ts");
 const body={status:"planning",destination:"Synthetic",departure_date:"2027-04-06",return_date:"2027-04-17",client_ids:[id],currency:"EUR"};
 reply.data={id,client_ids:[id]};
 let result=await trips.PATCH(request(body),{params:Promise.resolve({id})});
 assert.equal(result.status,200);assert.equal(calls.length,1);assert.ok(calls[0].url.endsWith("/rpc/crm_update_trip"));assert.equal(calls[0].init.method,"POST");
 calls=[];reply={ok:false,status:400,data:{message:"client_not_found"}};
 result=await trips.PATCH(request(body),{params:Promise.resolve({id})});
 assert.equal(result.status,409);assert.equal(calls.length,1);
 calls=[];reply={ok:true,status:200,data:[{id,status:"confirmed"}]};
 const move={action:"move",previous_status:"planning",status:"confirmed"};
 result=await trips.PATCH(request(move),{params:Promise.resolve({id})});
 assert.equal(result.status,200);assert.equal(result.body.trip.status,"confirmed");assert.equal(calls.length,1);
 assert.equal(calls[0].init.method,"PATCH");
 const moveQuery=new URL(calls[0].url).searchParams;
 assert.equal(moveQuery.get("id"),"eq."+id);
 assert.equal(moveQuery.get("status"),"eq.planning");
 assert.equal(moveQuery.get("archived_at"),"is.null");
 assert.deepEqual(Object.keys(JSON.parse(calls[0].init.body)).sort(),["status","updated_at"]);
 calls=[];reply.data=[];
 assert.equal((await trips.PATCH(request(move),{params:Promise.resolve({id})})).status,409);
 calls=[];
 assert.equal((await trips.PATCH(request({...move,status:"unknown"}),{params:Promise.resolve({id})})).status,400);assert.equal(calls.length,0);
 const bookingReference={action:"booking_reference",reference:" GBN-123456 ",previous_reference:null};
 calls=[];reply.data=[{id,reference:"GBN-123456"}];
 result=await trips.PATCH(request(bookingReference),{params:Promise.resolve({id})});
 assert.equal(result.status,200);
 assert.equal(new URL(calls[0].url).searchParams.get("reference"),"is.null");
 const patch=JSON.parse(calls[0].init.body);
 assert.equal(patch.reference,"GBN-123456");
 assert.deepEqual(Object.keys(patch).sort(),["reference","updated_at"]);
 reply.data=[];
 assert.equal((await trips.PATCH(request(bookingReference),{params:Promise.resolve({id})})).status,409);
 const tripList=load("src/app/api/crm/trips/route.ts");
 reply=url=>({
  ok:true,status:200,headers:new Headers(),
  json:async()=>Array.from({length:url.includes("/crm_emails?")?2:1},()=>({trip_id:id})),
 });
 result=await tripList.GET({...request({}),nextUrl:new URL("https://crm.invalid/api/crm/trips?view=board")});
 assert.equal(result.status,200);assert.deepEqual(result.body.board[id],{proposals:1,emails:2,documents:1});
 const documents=load("src/app/api/crm/documents/[id]/route.ts");
 calls=[];reply={ok:true,status:200,data:[{id}]};
 result=await documents.DELETE(request({}),{params:Promise.resolve({id})});
 assert.equal(result.status,200);assert.equal(calls.length,1);assert.equal(calls[0].init.method,"DELETE");
 calls=[];reply.data=[];
 result=await documents.DELETE(request({}),{params:Promise.resolve({id})});assert.equal(result.status,404);
 const params={params:Promise.resolve({id})};
 calls=[];reply={ok:false,status:400,data:{message:"trip_has_finance"}};
 result=await trips.DELETE(request({}),params);
 assert.equal(result.status,409);assert.match(result.body.error,/dados financeiros.*arquivar/i);
 const leads=load("src/app/api/crm/leads/[id]/route.ts");
 reply={ok:true,status:200,data:[{archived_at:"2026-11-11T00:00:00Z"}]};
 result=await leads.PATCH(request({archived:true}),params);
 assert.equal(result.status,200);assert.ok(result.body.archived_at);
 reply.data=[{archived_at:null}];
 result=await leads.PATCH(request({archived:false}),params);
 assert.equal(result.status,200);assert.equal(result.body.archived_at,null);
 reply={ok:false,status:400,data:{message:"lead_has_links"}};
 result=await leads.DELETE(request({}),params);assert.equal(result.status,409);
 reply={ok:true,status:200,data:[{id}]};
 result=await leads.DELETE(request({}),params);assert.equal(result.status,200);
 authorized=false;calls=[];
 result=await leads.DELETE(request({}),params);assert.equal(result.status,401);assert.equal(calls.length,0);
 authorized=true;

 const allLeads=load("src/app/api/crm/leads/route.ts");
 const records=Array.from({length:1101},(_,i)=>({id:i,status:"new"}));
 calls=[];
 reply=(url,init)=>{
  const query=new URL(url).searchParams;
  const offset=Number(query.get("offset"));
  assert.equal(query.get("order"),"created_at.desc,id");
  const page=records.slice(offset,offset+300);
  const total=init.headers.Prefer==="count=exact"?records.length:"*";
  return {ok:true,status:206,headers:new Headers({"Content-Range":offset+"-"+(offset+page.length-1)+"/"+total}),json:async()=>page};
 };
 result=await allLeads.GET(request({}));
 assert.equal(result.status,200);assert.deepEqual(result.body.leads,records);assert.equal(calls.length,4);

 const manual={full_name:"Pedido fictício",source:"whatsapp",phone:"+351000000000",follow_up_date:"2026-11-20"};
 calls=[];reply={ok:true,status:201,data:[{id,...manual,status:"new"}]};
 result=await allLeads.POST(request(manual));
 assert.equal(result.status,201);
 assert.equal(JSON.parse(calls[0].init.body).email,null);
 assert.equal(JSON.parse(calls[0].init.body).follow_up_date,manual.follow_up_date);
 calls=[];result=await allLeads.POST(request({...manual,source:"public_form"}));
 assert.equal(result.status,400);assert.equal(calls.length,0);
 calls=[];result=await leads.PATCH(request({...manual,action:"edit_details",client_id:id}),params);
 assert.equal(result.status,200);assert.ok(!Object.hasOwn(JSON.parse(calls[0].init.body),"client_id"));
 assert.match(new URL(calls[0].url).searchParams.get("source"),/whatsapp/);

 const templateApi=load("src/app/api/crm/email/templates/route.ts");
 calls=[];reply={ok:true,status:200,data:[{template_key:"received",subject:"Edited",body:"Dear {{cliente}}"}]};
 result=await templateApi.GET({nextUrl:new URL("https://example.invalid/?language=en")});
 assert.equal(result.status,200);assert.equal(result.body.templates.find(item=>item.key==="received").subject,"Edited");
 assert.ok(result.body.templates.some(item=>item.key==="quote"));
 calls=[];reply={ok:true,status:204,data:null};
 result=await templateApi.POST(request({key:"received",language:"en",subject:"Edited",body:"Dear {{cliente}}"}));
 assert.equal(result.status,200);assert.equal(JSON.parse(calls[0].init.body).language,"en");assert.equal(calls.length,1);
 calls=[];authorized=false;result=await templateApi.POST(request({key:"received",language:"en",subject:"Edited",body:"Dear {{cliente}}"}));
 assert.equal(result.status,401);assert.equal(calls.length,0);authorized=true;

 const {combineIdentityPages,readIdentityPage}=load("src/lib/crm-document-ocr.ts");
 const {extractTripFieldsFromPdfText}=load("src/lib/crm-trip-pdf.ts");
 const amount = text => {
  const {total_amount,currency} = extractTripFieldsFromPdfText(text);
  return [total_amount,currency];
 };
 assert.deepEqual(amount("Baseado em 4 adultos\nD E S D E\n1.286 €\nPor pessoa\nP R E Ç O   T O T A L\n5.145 €"),["5145","EUR"]);
 assert.deepEqual(amount("4 adultos\n1.250 €\n5.000 €\nPreço total: 5.145,50 EUR"),["5145.50","EUR"]);
 assert.deepEqual(amount("Price per person: $250\nGrand total: USD 1,275.15"),["1275.15","USD"]);
 assert.deepEqual(amount("Prix total\n1 275,15 €"),["1275.15","EUR"]);
 assert.deepEqual(amount("Preço por pessoa: 1.286 €\nTotal de taxas: 100 €\nSaldo em dívida: 400 €"),["","EUR"]);
 assert.deepEqual(amount("4 adultos\n1.250 €\n5.000 €"),["5000","EUR"]);
 assert.deepEqual(amount("Preço\n1.286 €\nPor pessoa"),["","EUR"]);
 const importServices = text => extractTripFieldsFromPdfText(text).services;
 const extraBookings = importServices([
  "Transfer: Aeroporto para hotel", "Fornecedor: Operador Exemplo", "Localizador: TR-123", "Data: 07/04/2027",
  "Atividade: Visita guiada", "Data: 08/04/2027", "Seguro de viagem: Plano Base", "Alojamento: Estadia Exemplo",
 ].join("\n"));
 assert.deepEqual(extraBookings.filter(service => service.service_type !== "accommodation")
  .map(service => [service.service_type,service.reference,service.starts_on]),
 [["transfer","TR-123","2027-04-07"],["activity","","2027-04-08"],["insurance","",""]]);
 const makeCell = (str, x, y) => ({str,transform:[1,0,0,1,x,y]});
 const airportTicket = [
  ...["From","To","Flight","Class","Date","Departure","Arrival","Resa"].map((text,index) => makeCell(text,index*60,800)),
  makeCell("Booking Reference",0,840),makeCell("TEST42",75,840),makeCell("Office",360,840),
  ...["Porto","Example Airport","XY0084","O","31Dec","21:30","07:15","Ok"].map((text,index) => makeCell(text,index*60,775)),
  makeCell("International",60,765),makeCell("Arrival Day+1",180,750),
  ...["Example Airport","Final Airport","XY1000","O","01Jan","10:30","13:15","Ok"].map((text,index) => makeCell(text,index*60,735)),
 ];
 const ticket = extractTripFieldsFromPdfText("Issuing Airline and date: Example Air 25Nov26", [airportTicket]);
 assert.deepEqual(ticket.services.map(s=>[s.reference,s.starts_on,s.ends_on,s.booking.origin,s.booking.destination_airport,s.booking.status,s.booking.pnr]), [
  ["XY0084","2026-12-31","2027-01-01","Porto","Example Airport International","confirmed","TEST42"],
  ["XY1000","2027-01-01","2027-01-01","Example Airport","Final Airport","confirmed","TEST42"],
 ]);
 assert.equal(extractTripFieldsFromPdfText("Electronic Ticket Receipt", [airportTicket]).services[0].starts_on,"");
 const duplicateHotel = importServices([
  "17 de abr. de 2027 21 de abr. de 2027 Acomodação: Hotel Exemplo by Operador Hotels 4",
  "Cidade — 4 noites: alojamento no Hotel Exemplo by Operador, perto do centro.",
  "Outra cidade — 3 noites: alojamento no Hotel Segunda Paragem, perto da estação.",
 ].join("\n"));
 assert.deepEqual(duplicateHotel.map(s=>[s.title,s.starts_on,s.ends_on]),[
  ["Hotel Exemplo by Operador Hotels","2027-04-17","2027-04-21"], ["Hotel Segunda Paragem","",""],
 ]);
 const wrappedStays = importServices([
  "Itinerário",
  "11 de abr. de 2027 14 de abr. de 2027",
  "Acomodação:Morning Sun Hotel",
  "Sem o transporte selecionado: De Yangshuopara Zhangjiajie",
  "14/04/2027",
  "17/04/2027",
  "Alojamento: Hotel Segunda Paragem",
  "Pagamento: 18/04/2027 20/04/2027",
  "Alojamento: Hotel Sem Datas",
 ].join("\n"));
 assert.deepEqual(wrappedStays.map(s=>[s.title,s.starts_on,s.ends_on]),[
  ["Morning Sun Hotel","2027-04-11","2027-04-14"],
  ["Hotel Segunda Paragem","2027-04-14","2027-04-17"],
  ["Hotel Sem Datas","",""],
 ]);
 assert.deepEqual(importServices("Hotéis\n11 de abr. de 2027 14 de abr. de 2027\nAcomodação:Morning Sun Hotel")
  .map(s=>[s.title,s.starts_on,s.ends_on]),[["Morning Sun Hotel","2027-04-11","2027-04-14"]]);
 assert.deepEqual(importServices("10 de abr. de 2027\uF06112 de abr. de 2027\nAcomodação:Morning Sun Hotel")
  .map(s=>[s.title,s.starts_on,s.ends_on]),[["Morning Sun Hotel","2027-04-10","2027-04-12"]]);
 const repeatStays = importServices("Alojamento: Hotel Exemplo\nCheck-in: 03/04/2027\nCheck-out: 05/04/2027\nAlojamento: Hotel Exemplo\nCheck-in: 17/04/2027\nCheck-out: 21/04/2027\nAlojamento no Hotel Exemplo, no centro.");
 assert.deepEqual(repeatStays.map(s=>s.starts_on),["2027-04-03","2027-04-17"]);
 const repeatFlights = importServices("Voo TP 123 LIS → FNC 05/04/2027\nTAP Air Portugal - TP 123\nLisboa (LIS) 05/04/2027\nFunchal (FNC) 05/04/2027");
 assert.equal(repeatFlights.filter(s=>s.service_type==="flight").length,1);
 const pdf = extractTripFieldsFromPdfText([
  "Localizador principal: TF-9911", "Finnair - AY 1740", "16:35 Lisbon (LIS) - 06/04/2027", "23:10 Helsinki (HEL) - 06/04/2027",
  "PNR: LOCALZ1", "Fuso da partida: Europe/Lisbon", "Finnair - AY 99", "00:35 Helsinki (HEL) - 07/04/2027",
  "17:40 Hong Kong (HKG) - 07/04/2027", "PNR: LOCALZ1", "Hotéis", "Hotel: Estadia Exemplo", "Check-in: 07/04/2027",
  "Check-out: 10/04/2027", "Cidade: Hong Kong", "Regime: Pequeno-almoço", "Tipo de quarto: Duplo", "Referência do hotel: HT-9191",
 ].join("\n"));
 assert.equal(pdf.reference,"TF-9911");
 const segments=pdf.services.filter(service=>service.service_type==="flight");
 assert.deepEqual(segments.map(service=>[service.booking.pnr,service.booking.origin,service.booking.destination_airport,service.booking.departure_time]),
  [["LOCALZ1","LIS","HEL","16:35"],["LOCALZ1","HEL","HKG","00:35"]]);
 assert.equal(segments[0].booking.departure_zone,"Europe/Lisbon");
 assert.equal(segments[1].booking.departure_zone,undefined);
 assert.equal(pdf.services.filter(service=>service.service_type==="accommodation").length,1);
 const stay=pdf.services.find(service=>service.service_type==="accommodation");
 assert.equal(stay.reference,"HT-9191");assert.equal(stay.booking.room,"Duplo");assert.equal(stay.booking.city,"Hong Kong");
 assert.equal(extractTripFieldsFromPdfText("PNR: LOCALZ1\nHotel: Exemplo").reference,"");
 const {normalizeTripService}=load("src/lib/crm-trip-services.ts");
 assert.ok(normalizeTripService(segments[0]));
 assert.equal(normalizeTripService({...segments[0],booking:{departure_zone:"Fake/Zone"}}),null);
 assert.equal(normalizeTripService({...segments[0],booking:{checkin_url:"javascript:alert(1)"}}),null);
 assert.equal(normalizeTripService({...stay,booking:{drive_url:"https://example.invalid/file"}}),null);
 const read=(text)=>readIdentityPage([text],"2026-11-11");
 const passport=read("PASSPORT\nFULL NAME: ANA SILVA\nDATE OF BIRTH: 1990-04-06");
 const identityCard=read("CARTÃO DE CIDADÃO\nVALIDADE: 2031-04-06");
 assert.equal(passport.full_name,"Ana Silva");assert.equal(identityCard.expires_on,"2031-04-06");
 assert.throws(()=>combineIdentityPages([passport,identityCard]),/páginas têm dados diferentes/);
 const unrelated=read("PASSPORT\nDATE OF EXPIRY: 2031-04-06");
 assert.equal(combineIdentityPages([passport,unrelated]).expires_on,"");
 const matching={...passport,full_name:"",document_number:"AB123456",expires_on:"2031-04-06"};
 const combined=combineIdentityPages([{...passport,document_number:"AB123456"},matching]);
 assert.equal(combined.expires_on,"2031-04-06");assert.equal(combined.full_name,"Ana Silva");

 const partial=read("NOME COMPLETO: ANA SILVA\nDATA DE NASCIMENTO: 06/04/1990\nN.º DO DOCUMENTO: AB123456");
 assert.equal(partial.document_type,null);assert.equal(partial.full_name,"Ana Silva");assert.equal(partial.birth_date,"1990-04-06");assert.equal(partial.document_number,"AB123456");
 assert.equal(read("PASSPORT\nPASSPORT NO. AB123456\nPASSPORT NO. CD123456").document_number,"");
 assert.equal(read("PASSPORT\nPASSPORT NO.\n2031-04-06").document_number,"");
 assert.equal(combineIdentityPages([passport,{...passport,expires_on:"2031-04-06"}]).expires_on,"2031-04-06");
 assert.deepEqual(read("SEM DADOS"),{document_type:null,full_name:"",birth_date:"",expires_on:"",document_number:""});

 const accentedPassport=readIdentityPage([
  "PASSAPORTE\n[01] PINTO EXEMPLO\n[02] JOÃO",
  "PPPRTPINTO<EXEMPLO<<JOAO<<<<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10",
 ],"2026-11-11");
 assert.equal(accentedPassport.full_name,"João Pinto Exemplo");
 assert.equal(accentedPassport.document_number,"L898902C3");
 assert.equal(accentedPassport.expires_on,"2012-04-15");
 const noisyPassport=read("P<PRTEXEMPLO<<ANA<MARIA<<<<<<<<<<<<<<<<<<<<<<\nAB12345671PRT9002155F3205013<<<<<<<<<<<<<<Q@Q");
 assert.equal(noisyPassport.document_number,"AB1234567");
 assert.equal(noisyPassport.birth_date,"1990-02-15");
 assert.equal(noisyPassport.expires_on,"2032-05-01");
 const passportCover = "PASSAPORTE\n[01] SILVA EXEMPLO\n[02] ANA MARIA\n[05] 12.09.1990\n[11] 25.09.2035\nDATE OF BIRTH: 12.09.2022\nDATE OF EXPIRY: 27.08.2035";
 const checkDigit = value => String([...value].reduce((sum, character, index) =>
  sum + Math.max(0, "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ".indexOf(character)) * [7, 3, 1][index % 3], 0) % 10);
 const validNumber = "XY123456";
 const numberCheck = checkDigit(validNumber + "<");
 const dateTail = "F350925" + checkDigit("350925");
 const birthCheck = checkDigit("900912");
 const printedHeader = "Passaporte\nPRT\n" + validNumber;
 const partialRow = numberCheck + "PRT900912" + birthCheck + dateTail;
 const partialPassport = read(printedHeader + "\n" + partialRow);
 assert.equal(partialPassport.document_number, validNumber);
 assert.equal(partialPassport.birth_date, "1990-09-12");
 assert.equal(partialPassport.expires_on, "2035-09-25");
 assert.equal(read(printedHeader + "\n" + (Number(numberCheck) + 1) % 10 + partialRow.slice(1)).document_number, "");
 assert.equal(read(printedHeader + "\n" + partialRow.slice(0,-1) + (Number(partialRow.at(-1)) + 1) % 10).expires_on, "");
 assert.equal(read(printedHeader + "\nPRT\nXY223356\n" + partialRow).document_number, "");
 const foldedRows = ["PRT900912", birthCheck + dateTail].join("\n");
 const damagedRow = numberCheck + "PRTOAO912" + birthCheck + dateTail;
 const recoveredPassport = readIdentityPage([passportCover, foldedRows, damagedRow], "2026-11-13", [validNumber]);
 assert.deepEqual(recoveredPassport, {document_type:"passport",full_name:"Ana Maria Silva Exemplo",birth_date:"1990-09-12",expires_on:"2035-09-25",document_number:validNumber});
 assert.equal(readIdentityPage([passportCover, foldedRows, damagedRow], "2026-11-13", ["XY123457"]).document_number, "");
 assert.equal(readIdentityPage([passportCover, damagedRow], "2026-11-13", [validNumber]).document_number, "");
 assert.equal(readIdentityPage([passportCover, foldedRows, damagedRow], "2026-11-13", [validNumber, "XY223356"]).document_number, "");
 const optional = "12345678<<<<<<";
 const checkedOptional = optional + checkDigit(optional);
 const compositeCheck = checkDigit(validNumber + "<" + numberCheck + "900912" + birthCheck + dateTail.slice(1) + checkedOptional);
 const numberlessRow = "PRT900912" + birthCheck + dateTail + checkedOptional + compositeCheck;
 assert.equal(readIdentityPage([passportCover, numberlessRow], "2026-11-13", [validNumber]).document_number, validNumber);
 assert.equal(readIdentityPage([passportCover, numberlessRow], "2026-11-13", ["XY123457"]).document_number, "");
 assert.equal(read("PASSAPORTE\nVálido até 05.06.2031").expires_on,"2031-06-05");
 // Numbered Portuguese passport panel: independent fields, including bracket
 // artefacts and O/0 confusion seen in photographs. Synthetic values only.
 const noisyCover = "PASSAPORTE\n{O1] SILVA EXEMPLO\nJO2] ANA MARIA\n105) 12.09.1990\n{11} 25.09.2035";
 const numbered = read(noisyCover);
 assert.equal(numbered.full_name,"Ana Maria Silva Exemplo");
 assert.equal(numbered.birth_date,"1990-09-12");
 assert.equal(numbered.expires_on,"2035-09-25");
 assert.equal(numbered.document_number, "");
 const truncatedLabels = read("PASSAPORTE\n101] SILVA EXEMPLO\n2) ANA MARIA\n1051 12.09.1990\n11] 25.09.2035");
 assert.equal(truncatedLabels.full_name,"Ana Maria Silva Exemplo");
 assert.equal(truncatedLabels.birth_date,"1990-09-12");
 assert.equal(truncatedLabels.expires_on,"2035-09-25");
 assert.equal(read(noisyCover + "\nPassport No. XY123456").document_number, "XY123456");
 assert.equal(readIdentityPage([noisyCover + "\nPassport No. XY123456"],"2026-11-11",["XY223356"]).document_number, "");
 const missingExpiry = read("PASSAPORTE\n{O1] SILVA EXEMPLO\nJO2] ANA MARIA\n105) 12.09.1990\n{11}");
 assert.equal(missingExpiry.full_name,"Ana Maria Silva Exemplo");
 assert.equal(missingExpiry.expires_on, "");
 const missingName = read("PASSAPORTE\n[01] SILVA EXEMPLO\n[05] 12.09.1990\n{11} 25.09.2035");
 assert.equal(missingName.full_name, "");
 assert.equal(missingName.expires_on, "2035-09-25");
 const splitBirth = read("PASSAPORTE\n[01] SILVA EXEMPLO\n[02] ANA MARIA\n[05]\n[11] 25.09.2035");
 assert.equal(splitBirth.birth_date, "");
 assert.equal(splitBirth.expires_on, "2035-09-25");
 const ambiguousNames = readIdentityPage(["PASSAPORTE\n[01] SILVA EXEMPLO\n[02] ANA MARIA", "[01] COSTA EXEMPLO\n[02] SOFIA MARIA"], "2026-11-11");
 assert.equal(ambiguousNames.full_name, "");
 const strayNumbered = read("PASSAPORTE\n[11] 25.09.2035");
 assert.equal(strayNumbered.expires_on, "");
 const recognizedLayout = readIdentityPage([noisyCover.replace("PASSAPORTE\n", ""), "P<PRTSILVA<EXEMPLO<<ANA<MARIA<"], "2026-11-11");
 assert.equal(recognizedLayout.document_type, "passport");
 assert.equal(recognizedLayout.full_name, "Ana Maria Silva Exemplo");
 assert.equal(recognizedLayout.expires_on, "2035-09-25");
 assert.equal(readIdentityPage([noisyCover,foldedRows,damagedRow],"2026-11-13",["XY123457"]).document_number, "");
 // The end of a skewed MRZ can be unreadable while its number and birth
 // check digits remain valid. No unchecked or conflicting number is accepted.
 const clipped = validNumber + "<" + numberCheck + "PRT900912" + birthCheck + "F35";
 assert.equal(readIdentityPage([noisyCover, clipped],"2026-11-11").document_number,validNumber);
 assert.equal(readIdentityPage([noisyCover, validNumber + "<" + (Number(numberCheck)+1)%10 + "PRT900912" + birthCheck],"2026-11-11").document_number,"");
 assert.equal(readIdentityPage([noisyCover, validNumber + "<" + numberCheck + "PRT900913" + checkDigit("900913")],"2026-11-11").document_number,"");
 const otherNumber="XY223356";
 const otherClipped=otherNumber + "<" + checkDigit(otherNumber+"<") + "PRT900912" + birthCheck;
 assert.equal(readIdentityPage([noisyCover,clipped,otherClipped],"2026-11-11").document_number,"");
 const alternative=read("PASSAPORTE\nSobrenome / Surname\nCOSTA TESTE\nGiven name(s): MARTA JOANA\nPassport No.\nXY123456\nD.O.B. 12/09/1990\nDate of expiration 25/09/2035");
 assert.deepEqual(alternative,{document_type:"passport",full_name:"Marta Joana Costa Teste",birth_date:"1990-09-12",expires_on:"2035-09-25",document_number:"XY123456"});

 const {lisbonDay}=load("src/lib/lisbon-day.ts");
 assert.equal(lisbonDay(new Date("2026-07-01T23:30:00Z")),"2026-07-02");
 assert.equal(lisbonDay(new Date("2026-12-01T23:30:00Z")),"2026-12-01");
 const form=load("src/app/api/trip-requests/route.ts");
 const lead={full_name:"Synthetic Test",email:"synthetic@example.invalid",destination:"Synthetic",adults:2,children_count:2,children_ages:[1,7],budget:"1500_2000",date_flexible:true,travel_period:"Segunda quinzena de abril",consent_privacy:true};
 calls=[];
 for (const dates of [{departure_date:"2020-01-03",return_date:"2020-01-10"},{return_date:"2020-01-10"}]) {
   result=await form.POST(request({...lead,...dates}));
   assert.equal(result.status,400);assert.equal(result.body.field,"dates");assert.equal(calls.length,0);
 }
 result=await form.POST(request({...lead,travel_period:" "}));
 assert.equal(result.status,400);assert.equal(result.body.field,"dates");assert.equal(calls.length,0);
 calls=[];reply={ok:false,status:400,data:{message:"rate_limited"}};
 result=await form.POST(request(lead,{"x-forwarded-for":"192.0.2.1"}));assert.equal(result.status,429);assert.equal(mails,0);assert.ok(calls[0].url.endsWith("/rpc/crm_submit_public_request"));const payload=JSON.parse(calls[0].init.body);assert.equal(payload.p_lead.travel_period,lead.travel_period);assert.match(payload.p_client_hash,/^[a-f0-9]{64}$/);assert.ok(!calls[0].init.body.includes("192.0.2.1"));
 reply={ok:true,status:200,data:{duplicate:true}};result=await form.POST(request(lead));assert.equal(result.status,200);assert.equal(mails,0);
 reply={ok:true,status:200,data:{duplicate:false}};result=await form.POST(request(lead));assert.equal(result.status,200);assert.equal(mails,1);assert.match(lastMail.text,/Período aproximado: Segunda quinzena de abril/);
 // The existing private operations bot receives a single summary alert per accepted, new web request.
 env.CRM_OPERATIONS_BOT_TOKEN="123:synthetic_token";
 env.CRM_OPERATIONS_CHAT_ID="12345";
 let telegramMode="ok", duplicate=false, telegramCount=0;
 const alerts=[];
 reply=async(url,init)=>{
   if(url.includes("/rpc/crm_submit_public_request"))return {ok:true,status:200,json:async()=>({duplicate})};
   assert.equal(url,"https://api.telegram.org/bot123:synthetic_token/sendMessage");
   assert.equal(init.method,"POST");
   telegramCount++;alerts.push(JSON.parse(init.body));
   if(telegramMode==="timeout")throw Error("synthetic transport timeout");
   return {ok:telegramMode==="ok",status:telegramMode==="ok"?200:429,json:async()=>({ok:telegramMode==="ok"})};
 };
 const before=mails;
 calls=[];result=await form.POST(request(lead));assert.equal(result.status,200);assert.equal(result.body.notificationPending,false);
 assert.equal(telegramCount,1);assert.equal(mails,before+1);
 assert.equal(alerts[0].chat_id,"12345");assert.match(alerts[0].text,/Novo pedido de viagem/);
 assert.match(alerts[0].text,/https:\/\/promo\.travelfrontiers\.pt\/admin\/crm/);
 assert.match(alerts[0].text,/Nome: Synthetic Test/);
 assert.match(alerts[0].text,/Destino: Synthetic/);
 assert.match(alerts[0].text,/Datas: Segunda quinzena de abril \(flexível\)/);
 assert.match(alerts[0].text,/Viajantes: 2 adultos \+ 2 crianças/);
 assert.match(alerts[0].text,/Orçamento por pessoa: 1\.500 € – 2\.000 €/);
 assert.doesNotMatch(alerts[0].text,/synthetic@example\.invalid/);
 assert.equal(alerts[0].link_preview_options.is_disabled,true);
 assert.equal(calls.length,2);
 duplicate=true;result=await form.POST(request(lead));assert.equal(result.status,200);assert.equal(telegramCount,1);
 duplicate=false;result=await form.POST(request({...lead,website:"honeypot"}));assert.equal(result.status,200);assert.equal(telegramCount,1);
 telegramMode="timeout";result=await form.POST(request(lead));assert.equal(result.status,200);assert.equal(result.body.notificationPending,false);assert.equal(telegramCount,2);assert.equal(mails,before+2);
 telegramMode="ok";mailFails=true;result=await form.POST(request(lead));assert.equal(result.status,200);assert.equal(result.body.notificationPending,false);assert.equal(telegramCount,3);
 telegramMode="rejected";result=await form.POST(request(lead));assert.equal(result.status,200);assert.equal(result.body.notificationPending,true);assert.equal(telegramCount,4);
 mailFails=false;telegramMode="ok";const savedHost=env.CRM_SMTP_HOST;delete env.CRM_SMTP_HOST;
 result=await form.POST(request(lead));assert.equal(result.status,200);assert.equal(result.body.notificationPending,false);assert.equal(telegramCount,5);
 env.CRM_SMTP_HOST=savedHost;
 const exactStart=lisbonDay();
 const exactEnd=lisbonDay(new Date(Date.now()+3*86400000));
 result=await form.POST(request({...lead,language:"fr",date_flexible:false,travel_period:null,departure_date:exactStart,return_date:exactEnd,adults:1,children_count:0,children_ages:[],budget:"undecided",phone:"+351000000000",notes:"Private note"}));
 assert.equal(result.status,200);assert.equal(telegramCount,6);
 assert.ok(alerts[5].text.includes("Datas: "+exactStart.split("-").reverse().join("/")+" a "+exactEnd.split("-").reverse().join("/")));
 assert.match(alerts[5].text,/Viajantes: 1 adulto/);
 assert.match(alerts[5].text,/Orçamento por pessoa: Ainda não defini/);
 assert.doesNotMatch(alerts[5].text,/Private note|\+351000000000|synthetic@example\.invalid/);
 result=await form.POST(request({...lead,full_name:"Synthetic\nFalso: sim",destination:"Madeira https://example.invalid",travel_period:"Abril @testhandle"}));
 assert.equal(result.status,200);assert.equal(telegramCount,7);
 assert.match(alerts[6].text,/Nome: Synthetic Falso: sim/);
 assert.doesNotMatch(alerts[6].text,/example\.invalid|@testhandle|\nFalso:/);
 delete env.CRM_OPERATIONS_BOT_TOKEN;delete env.CRM_OPERATIONS_CHAT_ID;
 console.log("New lead alerts: post-insert only, deduplicated, private chat, requested summary only, independent email fallback.");
 reply={ok:true,status:200,data:{duplicate:true}};
 const today=lisbonDay();
 const later=lisbonDay(new Date(Date.now()+3*86400000));
 result=await form.POST(request({...lead,travel_period:null,departure_date:today,return_date:later}));
 assert.equal(result.status,200);
 const cron=load("src/app/api/crm/checkin-reminders/route.ts");
 calls=[];result=await cron.GET(request({},{"x-vercel-cron":"1"}));assert.equal(result.status,401);assert.equal(calls.length,0);
 const renewal=load("src/app/api/crm/document-renewal-reminders/route.ts");
 const bearer={authorization:"Bearer synthetic-cron"};
 calls=[];result=await renewal.GET(request({},{"x-vercel-cron":"1"}));assert.equal(result.status,401);assert.equal(calls.length,0);
 env.VERCEL_ENV="preview";
 result=await renewal.GET(request({},bearer));assert.deepEqual(result.body,{skipped:true});assert.equal(calls.length,0);
 env.VERCEL_ENV="production";
 const common={id,document_type:"passport",expires_on:"2027-04-06",full_name:"Sofia <Exemplo>",language:"fr",email:"customer@example.invalid"};
 const jobs=[{...common,audience:"customer"},{...common,audience:"internal",email:null},
  {...common,audience:"customer",language:"pt",full_name:"Sofia Exemplo",expires_on:"2026-12-14"},null], finishes=[];
 reply=async(url,init)=>{
  const json=data=>({ok:true,status:200,json:async()=>data,text:async()=>JSON.stringify(data)});
  if(url.endsWith("crm_claim_document_renewal"))return json(jobs.shift());
  if(url.endsWith("crm_finish_document_renewal")){finishes.push(JSON.parse(init.body));return json(null);}
  if(url.includes("crm_email_templates"))return json(url.includes("language=eq.fr")
   ? [{template_key:"document_renewal",subject:"Renouvellement · {{tipo_documento}}",body:"Bonjour {{cliente}}. Expire le {{validade}}."}] : []);
  throw new Error("Unexpected mock request");
 };
 result=await renewal.GET(request({},bearer));assert.equal(result.status,200);assert.equal(result.body.sent,3);
 assert.deepEqual(renewalMails.map(mail=>mail.to),["customer@example.invalid","synthetic@example.invalid","customer@example.invalid"]);
 assert.ok(renewalMails.every(mail=>!mail.cc&&!mail.bcc&&mail.attachments[0].content.length>0));
 assert.match(renewalMails[0].subject,/Passeport/);assert.match(renewalMails[0].html,/Sofia &lt;Exemplo&gt;.*6 avril 2027/);
 assert.match(renewalMails[1].text,/não tem um email válido/);
 const portuguese=renewalMails[2];
 assert.match(portuguese.text,/^Olá Sofia Exemplo,\n\nO teu Passaporte termina a sua validade em 14 de dezembro de 2026\./);
 assert.match(portuguese.text,/ignorar este lembrete\.\nQuando tiveres o novo documento, responde a este email para combinarmos a atualização dos teus dados junto connosco e, quem sabe, vermos onde te vamos levar\./);
 assert.match(portuguese.text,/Com os melhores cumprimentos,\nTiago Ferreira\n\nTravel Frontiers · GupiTravel/);
 assert.equal(portuguese.text.match(/Tiago Ferreira/g)?.length,1);
 assert.equal(portuguese.attachments[0].contentDisposition,"inline");
 assert.ok(portuguese.html.includes('src="cid:'+portuguese.attachments[0].cid+'"'));
 assert.ok(finishes.every(item=>item.p_state==="sent"));
 const drive=load("src/app/api/crm/drive/route.ts");
 authorized=false;calls=[];result=await drive.GET(request({}));assert.equal(result.status,401);assert.equal(calls.length,0);
 const upload=load("src/lib/crm-drive-upload.ts").uploadCrmDriveFile;
 const file=new File([new Uint8Array(6*1024*1024)],"Synthetic.pdf",{type:"application/pdf"});
 const uploadedCalls=[];
 const send=async(url,init)=>{uploadedCalls.push({url,init});return uploadedCalls.length===1?{ok:true,headers:new Headers({Location:"https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=synthetic"})}:{ok:true,json:async()=>({id:"synthetic_file_id",name:file.name,mimeType:file.type})};};
 await upload(file,"synthetic-token","synthetic-folder",send);
 assert.equal(uploadedCalls.length,2);assert.equal(uploadedCalls[1].init.method,"PUT");assert.equal(uploadedCalls[1].init.body,file);
 let attempts=0;await assert.rejects(upload(file,"synthetic-token","synthetic-folder",async()=>{attempts++;return {ok:true,headers:new Headers({Location:"https://untrusted.invalid/upload/drive/files"})};}));assert.equal(attempts,1);
 console.log("PASS: atomic RPC-only trip save; missing-client rollback error; document delete/404; public rate limit; hashed IP; dedup suppresses mail; new request notifies; cron rejects forged header; Drive requires CRM auth; archive and guarded deletes; pagination beyond 1,000; document isolation; flexible period validation and notification.");
})().catch(error=>{console.error(error);process.exitCode=1});

