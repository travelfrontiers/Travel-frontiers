/* Regression checks: actual handlers, simulated network, no real data or emails. */
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
let ts;try{ts=require("typescript");}catch{ts=require("/opt/homebrew/lib/node_modules/openclaw/node_modules/typescript/lib/typescript.js");}
let authorized=true,calls=[],replies=[];
const id="12345678-1234-4123-8123-123456789abc",second="22345678-1234-4123-8123-123456789abc";
function load(file,clock=Date,env=process.env){
 const source=ts.transpileModule(fs.readFileSync(path.join(__dirname,"..",file),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,mod={exports:{}};
 const req=name=>name==="next/server"?{NextResponse:{json:(body,options={})=>({body,status:options.status||200})}}:name==="@/lib/crm-api"?{isAuthorizedStudioUser:async()=>authorized,supabaseAdminConfig:()=>({url:"https://synthetic.invalid",headers:{apikey:"synthetic"}})}:name.startsWith("@/")?load("src/"+name.slice(2)+".ts"):name.startsWith("./")?load(path.join(path.dirname(file),name+".ts")):require(name);
 new Function("require","module","exports","Date","process","fetch",source)(req,mod,mod.exports,clock,{env},async(url,init={})=>{calls.push({url,init});const reply=replies.shift();if(!reply)throw new Error("Unexpected fetch: "+url);return {ok:reply.status===undefined||reply.status<400,status:reply.status||200,json:async()=>reply.data,text:async()=>JSON.stringify(reply.data??[]),headers:new Headers(reply.headers||{})};});return mod.exports;
}
const request=(body={},query="")=>({text:async()=>JSON.stringify(body),json:async()=>body,headers:new Headers(),nextUrl:new URL("https://synthetic.invalid/"+query)});
const reset=(...items)=>{calls=[];replies=items;};
(async()=>{
 // Run the production handler with a synthetic clock, project and transport.
 const cronPath="/api/crm/complete-trips";
 assert.deepEqual(require("../vercel.json").crons.filter(c=>c.path===cronPath),[{path:cronPath,schedule:"0 1 * * *"}]);
 const cronEnv={VERCEL_ENV:"preview",CRON_SECRET:"test-only"};
 let instant="2026-12-19T23:59:59Z";
 class Clock extends Date { constructor(...args){super(...(args.length?args:[instant]));} }
 const completion=load("src/app"+cronPath+"/route.ts",Clock,cronEnv);
 const cronRequest=request();
 reset();
 assert.equal((await completion.GET(cronRequest)).status,401);
 cronRequest.headers.set("authorization","Bearer test-only");
 assert.deepEqual((await completion.GET(cronRequest)).body,{skipped:true});
 cronEnv.VERCEL_ENV="production";
 assert.deepEqual((await completion.GET(cronRequest)).body,{completed:0});
 assert.equal(calls.length,0);
 for(const [now,today] of [["2026-12-20T01:00:00Z","2026-12-20"],["2027-07-14T23:15:00Z","2027-07-15"]]){
  instant=now;
  reset({status:204,headers:{"Content-Range":"*/2"}},{data:[]},{status:204,headers:{"Content-Range":"*/0"}},{data:[]});
  assert.deepEqual((await completion.GET(cronRequest)).body,{completed:2,sharesPurged:0});
  assert.deepEqual((await completion.GET(cronRequest)).body,{completed:0,sharesPurged:0});
  assert.equal(calls.length,4);
  for(const {url,init} of calls.filter(call=>call.url.includes("/crm_trips?"))){
   const {pathname,searchParams:q}=new URL(url);
   assert.equal(pathname,"/rest/v1/crm_trips");
   assert.equal(init.method,"PATCH");
   assert.equal(q.get("archived_at"),"is.null");
   assert.equal(q.get("status"),"in.(confirmed,travelling)");
   assert.deepEqual(q.getAll("return_date"),["gte.2026-12-19","lt."+today]);
   assert.deepEqual(JSON.parse(init.body),{status:"completed",updated_at:new Date(now).toISOString()});
  }
 }
 reset({status:503});
 assert.equal((await completion.GET(cronRequest)).status,502);
 console.log("Trip completion: rollout boundary, Lisbon clock, filters, retry, production and failure guards OK");
 const workflow=load("src/app/api/crm/reservation-flow/route.ts");
 const paidTrip={status:"confirmed",archived_at:null,customer_received:50,customer_net:50};
 for(const action of ["prepare","delivered","itinerary-facts"]){
   reset({data:[{...paidTrip,customer_received:50,customer_net:0}]});
   assert.equal((await workflow.POST(request({trip_id:id,action}))).status,409);
   assert.equal(calls.length,1);
 }
 const importInput={trip_id:id,action:"itinerary-facts"};
 authorized=false;reset();assert.equal((await workflow.POST(request(importInput))).status,401);assert.equal(calls.length,0);authorized=true;
 const sourceTrip={...paidTrip,destination:"Japão",departure_date:"2027-04-02",return_date:"2027-04-12"};
 const services=[
   {service_type:"flight",title:"Lisboa a Tóquio",starts_on:"2027-04-02",ends_on:"2027-04-03",provider:"Companhia de teste",
    booking:{flight_number:"ZZ123",origin:"LIS",destination_airport:"HND",departure_time:"15:00",arrival_time:"08:00",status:"confirmed",pnr:"SECRET123",email:"private@example.invalid"}},
   {service_type:"accommodation",title:"Hotel A",starts_on:"2027-04-03",ends_on:"2027-04-06",booking:{status:"confirmed"}},
   {service_type:"accommodation",title:"Hotel B",starts_on:"2027-04-06",ends_on:"2027-04-09",booking:{status:"requested"}},
   {service_type:"accommodation",title:"Hotel C",starts_on:null,ends_on:null,booking:{status:"pending"}},
   {service_type:"transfer",title:"Transfer cancelado",booking:{status:"cancelled"}},
   {service_type:"insurance",title:"Apólice"},
 ];
 reset({data:[sourceTrip]},{data:services});
 const imported=await workflow.POST(request(importInput));
 assert.equal(imported.status,200);
 assert.equal(calls.length,2);
 assert.ok(calls.every(call=>!(call.init.method && call.init.method!=="GET") && !call.url.includes("/storage/")));
 assert.equal(imported.body.facts.partida,"2027-04-02");
 assert.equal(imported.body.facts.regresso,"2027-04-12");
 assert.match(imported.body.facts.resumo,/N.º voo: ZZ123/);
 assert.match(imported.body.facts.resumo,/Chegada local: 2027-04-03 · 08:00/);
 assert.match(imported.body.facts.resumo,/Hotel C/);
 assert.doesNotMatch(JSON.stringify(imported.body),/SECRET123|private@|Apólice|Transfer cancelado/);
 assert.deepEqual(imported.body.facts.alojamentos,[
   {nome:"Hotel A",entrada:"2027-04-03",saida:"2027-04-06"},
   {nome:"Hotel B (por confirmar)",entrada:"2027-04-06",saida:"2027-04-09"},
 ]);
 reset({data:[{...sourceTrip,departure_date:null,return_date:null}]},{data:[]});
 const emptyImport=await workflow.POST(request(importInput));
 assert.equal(emptyImport.status,200);
 assert.equal(emptyImport.body.facts.partida,"");
 assert.match(emptyImport.body.facts.resumo,/Não há serviços/);
 const deliveryIds=[];
 for(const amount of [50,100]){
   reset({data:[{...paidTrip,customer_received:amount,customer_net:amount}]},{status:201});
   assert.equal((await workflow.POST(request({trip_id:id,action:"delivered"}))).status,200);
   const task=JSON.parse(calls[1].init.body);
   assert.equal(task.completed,true);deliveryIds.push(task.id);
 }
 assert.equal(deliveryIds[0],deliveryIds[1]);
 const calendar=load("src/lib/crm-calendar.ts");
 assert.equal(calendar.addDays("2027-03-28",1),"2027-03-29");
 assert.equal(calendar.addDays("2028-02-28",1),"2028-02-29");
 assert.deepEqual(calendar.calendarDays("2027-04-01","week"),["2027-03-29","2027-03-30","2027-03-31","2027-04-01","2027-04-02","2027-04-03","2027-04-04"]);
 assert.equal(calendar.calendarDays("2027-02-28","month").length,42);
 assert.equal(calendar.lisbonDay("2027-04-01T23:30:00Z"),"2027-04-02");
 const proposal=load("src/app/api/crm/proposals/route.ts"),templates=load("src/app/api/crm/checklist-templates/route.ts"),activity=load("src/app/api/crm/activity/route.ts"),duplicates=load("src/app/api/crm/clients/duplicates/route.ts"),agenda=load("src/app/api/crm/calendar/route.ts"),tasks=load("src/app/api/crm/tasks/[id]/route.ts");
 authorized=false;reset();for(const route of [proposal,templates,activity,duplicates,agenda])assert.equal((await route.GET(request())).status,401);assert.equal(calls.length,0);authorized=true;
 reset({data:[],headers:{"content-range":"*/0"}});
 const linkedProposals=await proposal.GET(request({},`?trip_id=${id}&status=accepted`));
 assert.equal(linkedProposals.status,200);assert.deepEqual(linkedProposals.body,{proposals:[],total:0});
 const proposalFilters=new URL(calls[0].url).searchParams;
 assert.equal(proposalFilters.get("trip_id"),`eq.${id}`);assert.equal(proposalFilters.get("status"),"eq.accepted");
 reset();assert.equal((await proposal.GET(request({},"?trip_id=invalid"))).status,400);assert.equal(calls.length,0);
 const {customerEvents}=load("src/lib/crm-customer-events.ts");
 reset({data:[{trip_id:id,submitted_at:"2027-04-04T10:00:00Z"}]},
   {data:[{id:"a",trip_id:id,occurred_at:"2027-04-04T09:00:00Z"},{id:"b",trip_id:id,occurred_at:"2027-04-03T11:00:00Z"}]});
 const updates=await customerEvents({url:"https://synthetic.invalid",headers:{}},"2027-04-05");
 assert.deepEqual(updates.events.map(e=>e.tab),["posttrip","communications"]);
 assert.equal(updates.partial,false);
 const {includeNewPreparations,makeMessage}=await import("../src/lib/crm-operations-engine.mjs");
 const action={kind:"contact",key:"reply-a",date:"2027-04-04",notify:false,detail:"Rever",title:"Viagem",url:"https://synthetic.invalid"};
 const digest=makeMessage(includeNewPreparations([action]),"2027-04-05",false);
 assert.equal(digest.count,1);
 assert.equal(makeMessage(includeNewPreparations([action],digest.preparations),"2027-04-06",false).count,0);
 reset({data:[{id:"mail",direction:"in",subject:"Reply",occurred_at:"2027-04-03T12:00:00Z"}]},
   {data:[{id:"new",created_at:"2027-04-03T16:00:00Z"},{id:"old",created_at:"2027-04-02T12:00:00Z"}],headers:{"content-range":"0-1/2"}});
 const timeline=await activity.GET(request({},"?timeline=1&trip_id="+id));
 assert.equal(timeline.status,200);
 assert.deepEqual(timeline.body.events.map(e=>e.id),["new","mail-mail","old"]);
 assert.equal(timeline.body.total,3);
 assert.ok(calls.every(call=>new URL(call.url).searchParams.get("trip_id")==="eq."+id));
 const alerts=load("src/app/api/crm/trip-alerts/route.ts");
 authorized=false;reset();assert.equal((await alerts.GET(request({},`?trip_id=${id}`))).status,401);assert.equal(calls.length,0);authorized=true;
 reset({data:[{id:"p",label:"Sinal",due_on:"2026-11-01",currency:"EUR",amount_remaining:50}]},{data:[{id:"q",title:"Orçamento",valid_until:"2026-11-03"}]});
 const alertReply=await alerts.GET(request({},`?trip_id=${id}`));
 assert.equal(alertReply.status,200);assert.deepEqual(alertReply.body.alerts.map(alert=>alert.target),[{type:"trip",id,finance:true},{type:"proposal",id:"q"}]);
 assert.ok(calls.every(call=>new URL(call.url).searchParams.get("trip_id")==="eq."+id));
 const {bookingAlerts,tripContextAlerts}=load("src/lib/crm-trip-alerts.ts");
 const alertTrip={id,status:"confirmed",archived_at:null,departure_date:"2027-04-02",return_date:"2027-05-04",tasks:[{id:"check",title:"Check-in",due_at:"2027-04-01T23:30:00Z",source_service_id:second,completed:false},{id:"done",title:"Feita",due_at:"2027-04-01T23:30:00Z",completed:true}]};
 const documentAlert={id:"doc",date:"2027-05-02",kind:"Documento",target:{type:"client",id}};
 assert.deepEqual(tripContextAlerts(alertTrip,"2027-04-01",[documentAlert],null).map(item=>[item.kind,item.date]),[["Documento","2027-05-02"],["Partida","2027-04-02"]]);
 assert.deepEqual(tripContextAlerts({...alertTrip,status:"cancelled"},"2027-04-01",[documentAlert],null),[]);
 const activeFlight={id:second,title:"LIS → HKG",service_type:"flight",starts_on:"2027-04-02",ends_on:"2027-04-03",booking:{status:"confirmed"}};
 const flightAlerts=bookingAlerts({...alertTrip,services:[activeFlight]},"2027-04-01",Date.parse("2027-04-01T22:30:00Z"));
 assert.equal(flightAlerts.length,1);assert.equal(flightAlerts[0].kind,"Check-in");
 assert.equal(flightAlerts[0].date,"2027-04-02");assert.equal(flightAlerts[0].target.tripTab,"flights");
 assert.equal(bookingAlerts({...alertTrip,services:[{...activeFlight,booking:{status:"cancelled"}}]},"2027-04-01",0).length,0);
 const valid={action:"save",id:null,client_id:id,expected_version:0,data:{title:"Synthetic quote",total_amount:1234.56,currency:"EUR",departure_date:"2027-04-06",return_date:"2027-04-17"}};
 reset({data:{id,current_version:1}});let r=await proposal.POST(request(valid));assert.equal(r.status,201);assert.equal(calls.length,1);assert.ok(calls[0].url.endsWith("/rpc/crm_save_proposal"));
 reset({status:400,data:{message:"stale_version"}});r=await proposal.POST(request({...valid,id,expected_version:1}));assert.equal(r.status,409);assert.equal(calls.length,1);
 for(const patch of [{return_date:"2027-04-01"},{departure_date:"2027-02-30"},{total_amount:""},{total_amount:-1},{currency:"EURO"}]){reset();assert.equal((await proposal.POST(request({...valid,data:{...valid.data,...patch}}))).status,400);assert.equal(calls.length,0);}
 reset();assert.equal((await duplicates.POST(request({source_id:id,target_id:second,fields:{},confirmed:false}))).status,400);assert.equal(calls.length,0);
 reset();assert.equal((await agenda.GET(request({},"?from=2027-01-01&to=2028-01-01"))).status,400);assert.equal(calls.length,0);
 reset();assert.equal((await templates.POST(request({action:"save",name:"Test",travel_type:"all",active:true,auto_apply:true,items:[{id,anchor:"departure",offset_days:-3,phase:"before",title:"Test"},{id,anchor:"departure",offset_days:1,phase:"during",title:"Other"}]}))).status,400);assert.equal(calls.length,0);
 const task={id,title:"Synthetic task",due_at:"2027-04-01T11:00:00Z",source_service_id:null,template_item_id:second,template_override:false};
 reset({data:[task]},{data:[{...task,completed:true}]});r=await tasks.PATCH(request({title:task.title,due_date:"2027-04-01",completed:true}),{params:Promise.resolve({id})});assert.equal(r.status,200);let body=JSON.parse(calls[1].init.body);assert.equal(body.due_at,task.due_at);assert.equal(body.template_override,false);
 reset({data:[task]},{data:[{...task,title:"Changed"}]});await tasks.PATCH(request({title:"Changed",due_date:"2027-04-01",completed:false}),{params:Promise.resolve({id})});assert.equal(JSON.parse(calls[1].init.body).template_override,true);
 reset({data:[{...task,source_service_id:second}]},{data:[task]});await tasks.PATCH(request({title:"Try changing a flight task",due_date:null,completed:true}),{params:Promise.resolve({id})});assert.deepEqual(JSON.parse(calls[1].init.body),{completed:true});
 reset({status:204});r=await tasks.DELETE(request(),{params:Promise.resolve({id})});assert.equal(r.status,200);assert.ok(calls[0].url.endsWith("/rpc/crm_delete_task"));
 reset({status:400,data:{message:"flight_managed_task"}});assert.equal((await tasks.DELETE(request(),{params:Promise.resolve({id})})).status,409);
 const trip={id:"33345678-1234-4123-8123-123456789abc",destination:"Synthetic",client_id:id,crm_trip_clients:[{client_id:second}]};
 reset({data:[{...trip,departure_date:"2027-04-02",return_date:null}]},{data:[{id,trip_id:trip.id,title:"Task across midnight",due_at:"2027-04-01T23:30:00Z",completed:false,crm_trips:trip}]},{data:[]},{data:[]},{data:[]},{data:[]});
 r=await agenda.GET(request({},"?from=2027-04-02&to=2027-04-02"));assert.equal(r.status,200);assert.equal(r.body.entries.length,2);assert.equal(r.body.entries[1].date,"2027-04-02");assert.ok(r.body.entries.every(e=>e.clientIds.includes(second)));
 reset({data:[],headers:{"content-range":"*/0"}});r=await activity.GET(request({},"?client_id="+id));assert.equal(r.status,200);assert.deepEqual(r.body.events,[]);assert.ok(calls[0].url.includes("client_id=eq."));
 console.log("PASS: calendar/DST/leap years; authorization; proposal trip filter, version conflict and field validation; manual merge confirmation; template IDs; task override/completion/flight protection; RPC task deletion; calendar includes all travelers; dossier history filter.");
})().catch(error=>{console.error(error);process.exitCode=1;});
