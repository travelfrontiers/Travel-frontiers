const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(file, mocks={}) {
  const {outputText,diagnostics}=ts.transpileModule(readFileSync(path.join(__dirname,"..",file),"utf8"),{
    reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
  });
  assert.deepEqual(diagnostics,[]);
  const mod={exports:{}};
  new Function("exports","require","module","process",outputText)(mod.exports,key=>mocks[key]??require(key),mod,{env:{},cwd:process.cwd});
  return mod.exports;
}

const guide=load("src/lib/itinerary-guide.ts");
const {crmItineraryFacts}=load("src/lib/crm-itinerary-facts.ts",{"./crm-booking-details":{bookingStates:{confirmed:"Confirmado",pending:"Por confirmar"}}});
const {parseItineraryDraft}=load("src/lib/itinerary-draft.ts");
const {mobileGuide}=load("src/lib/itinerary-mobile.ts",{"./itinerary-guide":guide});
const date=i=>"2027-04-"+String(i).padStart(2,"0");
const flight=(i,status="confirmed")=>({service_type:"flight",starts_on:date(i),ends_on:date(i+1),booking:{status,flight_number:"XY"+i}});
const facts=crmItineraryFacts({departure_date:date(7),return_date:date(21)},[flight(21),flight(6),flight(3,"cancelled")]);
assert.deepEqual([facts.partida,facts.regresso],[date(6),date(22)]);
assert.equal(guide.flightRange(facts),null);
const legacy={...facts,partida:date(7),regresso:date(21),obrigatorios:"Shenzhen"};
assert.deepEqual(guide.flightRange(legacy),{partida:date(6),regresso:date(22),dias_transito:[6,7,21,22].map(date)});
const stay=(a,b)=>({nome:"Hotel "+a,entrada:date(a),saida:date(b)});
const stays=[stay(7,11),stay(11,14),stay(14,17),stay(17,21)];
const routes={7:["Comboio Hong Kong para Guangzhou"],11:["Comboio Cantão para Yangshuo"],14:["Transfer Yangshuo para Guilin","Comboio Guilin para Zhangjiajie"],17:["Comboio Zhangjiajie para Hong Kong"],20:["Ferry Hong Kong para Macau","Ferry Macau para Hong Kong"]};
const days=Array.from({length:15},(_,i)=>{
  const d=i+7,base=d<11?"Cantão":d<14?"Yangshuo":d<17?"Zhangjiajie":d===19?"Ilha de Lantau":d===20?"Macau":"Hong Kong";
  return {date:date(d),base,title:"Visita a "+base,morning:["Museu "+i+" — visita"],afternoon:[],evening:[],alternatives:[],highlight:"",logistics:"",
    lunch:i<2?{nome:"Café Central",porque:"",preco:"",morada:"",maps:""}:null,dinner:null,
    transports:(routes[d]??[]).map(route=>({route,departure:"",arrival:"",tips:""}))};
});
const itinerary={title:"Guia <script>alert(0)</script>",days,introduction:"",tips:["Usa o metro","Usa o metro."],support:"PRIVADO",
  route:["Hong Kong","Cantão","Yangshuo","Zhangjiajie","Wan Chai","Macau","Guilin","Ilha de Lantau","Lantau Island"]};
const draft=parseItineraryDraft({itinerary,stays,photoQueries:Array(16).fill(""),transitDates:[]});
const legs=guide.routeLegs(itinerary,stays);
assert.deepEqual(legs.filter(l=>l.date).map(l=>l.label),["Hong Kong","Cantão","Yangshuo","Guilin","Zhangjiajie","Hong Kong","Ilha de Lantau","Hong Kong","Macau","Hong Kong"]);
assert.equal(legs.at(-1).date,"");
assert.equal(legs.find(l=>l.label==="Macau").mode,"boat");
assert.ok(legs.find(l=>l.label==="Ilha de Lantau").excursion);
const issues=guide.review(draft,legacy).map(i=>i.message).join("\n");
for(const v of ["2027-04-06","2027-04-22","Shenzhen","Café Central","Wan Chai","XY6","dicas repetidas"]) assert.ok(issues.includes(v),v);
for(const [a,b] of [["Lisboa","Porto"],["Tokyo","Kyoto"],["Toronto","Ottawa"]]){
  const days=[a,b,a].map((base,i)=>({base,title:base,date:date(7+i)}));
  assert.deepEqual(guide.routeLegs({route:[a,b],days},[]).map(l=>l.label),[a,b,a]);
}
const pinned=Array(16).fill("");
pinned[1]="https://www.pexels.com/photo/skyline-at-sunset-123/";
assert.deepEqual(parseItineraryDraft({...draft,photoPins:pinned}).photoPins,pinned);
assert.throws(()=>parseItineraryDraft({...draft,photoPins:["https://example.com/image.jpg",...pinned.slice(1)]}),/origem/);
const other=structuredClone(draft);
other.itinerary.days[0].tickets="javascript:alert(1)";
assert.throws(()=>parseItineraryDraft(other),/HTTPS/);
other.itinerary.days[0].dinner={nome:"Refeição a bordo",maps:"https://maps.google.com/?q=test"};
const html=mobileGuide(other,[]);
assert.doesNotMatch(html,/<script|javascript:|maps.google.com\/\?q=test/);
assert.match(html,/&lt;script&gt;/);
assert.equal(html.match(/<article id="dia-/g).length,15);
assert.match(html,/Regressar ao hotel/);
const document=new (require("jsdom").JSDOM)(html).window.document;
assert.equal(document.querySelectorAll("script,iframe").length,0);
for(const a of document.querySelectorAll('a[href^="#"]'))assert.ok(document.querySelector(a.hash));
assert.ok(document.querySelector('meta[http-equiv="Content-Security-Policy"]'));
let calls=0,next={};
const {revise}=load("src/lib/itinerary-revise.ts",{"./itinerary-guide":guide,"./gemini":{generateText:async prompt=>{
  calls++;assert.doesNotMatch(prompt,/PRIVADO/);return JSON.stringify(next);
}}});
(async()=>{
  draft.itinerary.days[1].locked=true;
  const before=JSON.stringify(draft);
  const propose=(scope,i=0)=>revise(draft,i,scope,"",facts,"");
  await assert.rejects(propose("day",1),/desbloqueado/);
  assert.equal(calls,0);
  next={morning:["Jardim"],evening:["ignored"],base:"ignored"};
  assert.deepEqual(await propose("morning"),{morning:["Jardim"]});
  next={morning:[],evening:[],afternoon:["Novo"]};
  await assert.rejects(propose("order"),/alterava/);
  next.afternoon=days[0].morning;
  assert.deepEqual(await propose("order"),next);
  next={lunch:days[0].lunch};
  await assert.rejects(propose("lunch"),/já aparece/);
  next={lunch:{nome:"Bistrô Novo",morada:"Rua das Flores",porque:"",preco:""}};
  assert.match((await propose("lunch")).lunch.maps,/google.com\/maps/);
  assert.equal(JSON.stringify(draft),before);
  console.log("Guide chronology, overnight flights, excursions, alerts, selective revisions, privacy and mobile export passed.");
})().catch(err=>{console.error(err);process.exitCode=1;});
