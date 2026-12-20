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

const first={partida:"2027-04-19",regresso:"2027-04-20",resumo:"Dia 19 Macau; pessoa@example.org",dias_transito:[],alojamentos:[]};
const blankMeal={nome:"",porque:"",morada:"",localidade:"",preco:""};
const plan={introducao:"Introdução de teste",capa_nome_ingles:"",percurso:["Hong Kong"],dicas:[],
  dias:["2027-04-19","2027-04-20"].map(data=>({data,tipo:"transito",titulo_dia:"Hong Kong",local:"Hong Kong",destaque:"",logistica:"Deslocação",manha:[],tarde:[],noite:[],alternativas:[],sugestao_almoco:blankMeal,sugestao_jantar:blankMeal,imagem_nome_ingles:"",transportes:[]}))};
let receipt;
const saved=new Map(),runs=new Map(),calls=[]; let reads=0,draftWrites=0,mode="",pdf=0,word=0;
const failures=[];
const quota=()=>Object.assign(new Error("quota"),{status:429});
const checks=[];
let qualityResponse;
const quality=load("src/lib/itinerary-quality.ts",{"./gemini":{generateText:async(prompt,options)=>{
  checks.push({prompt,options});
  if(qualityResponse instanceof Error)throw qualityResponse;
  return JSON.stringify(qualityResponse);
}}});
const route=load("src/app/api/generate-itinerary/route.ts", {
  "@/lib/itinerary-guide":load("src/lib/itinerary-guide.ts"),"@/lib/itinerary-destinations":load("src/lib/itinerary-destinations.ts"),"@/lib/itinerary-translation":{},"@/lib/itinerary-revise":{},"@/lib/itinerary-quality":quality,"@/lib/itinerary-mobile":{},
  "next/server":{NextResponse:Response}, "@google/genai":{ThinkingLevel:{LOW:"LOW"}},
  "@/lib/studio-request":{studioJson:req=>req.json(),authorizeTool:async req=>req.headers.has("authorized")?null:Response.json({}, {status:401})},
  "@/lib/itinerary-source":{sourceExtension:key=>typeof key==="string"&&key.endsWith(".txt")?"txt":null,
    loadPrivateSource:async()=>{reads++;return Buffer.from("Fonte sintética");},
    privateReview:async(id,signature)=>signature?(receipt={signature}):receipt,
    privateItineraryDraft:async(id,draft)=>draft?draftWrites++:{marker:"old"},
    privateItineraryFacts:async(id,facts)=>facts?(saved.set(id,JSON.parse(facts)),null):saved.get(id)??null,
    privateItineraryRun:async(id,run)=>run?(runs.set(id,JSON.parse(run)),null):runs.get(id)??null},
  "@/lib/gemini":{...load("src/lib/gemini.ts"),generateText:async(prompt,options)=>{
    const extract=prompt.startsWith("Extrai"); calls.push({extract,options,prompt});
    if (!extract && failures.length) {
      const failure=failures.shift();
      if(failure==="invalid")return JSON.stringify({...plan,dias:[]});
      if(failure==="abort")throw new DOMException("Test deadline","AbortError");
      throw Object.assign(new Error("provider failure"),{status:failure});
    }
    if ((extract&&mode==="extraction quota")||(!extract&&mode==="writing quota")) throw quota();
    if (!extract && mode==="writing unavailable") throw Object.assign(new Error("provider unavailable"),{status:503});
    if (!extract && mode==="writing timeout") throw Object.assign(new Error("provider deadline"),{status:504});
    if (mode==="blocks"||mode==="short") {
      const dates=prompt.match(/Usa exatamente estas datas, na mesma ordem: ([^.]*)/)[1].split(", ");
      if(mode==="blocks") assert.equal(dates.length,6); else assert.ok(dates.length>0&&dates.length<=3);
      return JSON.stringify({...plan,...(options.schema.properties.plano?{plano:["Esboço global de teste"]}:{}),percurso:[dates[0]],dias:dates.map(data=>({...plan.dias[0],data,tipo:"visita",
        manha:["Museu","Jardim"],tarde:["Palácio","Rua antiga"],noite:["Passeio"]}))});
    }
    return JSON.stringify(extract?first:plan);
  }},
  "@/lib/itinerary-images":{loadItineraryPhotos:async()=>[]},
  "@/lib/itinerary-pdf":{createItineraryPdf:async()=>{pdf++;return Buffer.from("%PDF-1.6");}},
  "@/lib/itinerary-word":{createItineraryWord:async()=>{word++;return Buffer.from("PK fixture");}},
  "@/lib/itinerary-draft":{parseItineraryDraft:d=>d,parseTransportSegments:a=>a??[]},
  "node:fs/promises":{readFile:async()=>Buffer.alloc(10)},mammoth:{},
});
async function call(operation,body,expected=200,authorized=true){
  const request=new Request("https://example.test/itinerary",{method:"POST",headers:authorized?{authorized:"yes"}:{},body:JSON.stringify({operation,draftId:"fixture-document",...body})});
  const response=await route.POST(request);
  assert.equal(response.status,expected,await response.clone().text());
  return response.headers.get("Content-Type")?.includes("json")?response.json():response;
}
(async()=>{
  const signature="a".repeat(64);
  await call("accept-review",{signature:"invalid"},422);
  await call("accept-review",{signature});
  assert.equal((await call("load",{})).accepted,signature);
  assert.equal(draftWrites,0);
  const workspace=load("src/lib/itinerary-workspace.ts");
  for (const target of [{type:"trip",id:"aabbccdd-ffff-4987-bbbb-ffeeddccbbaa"},{type:"document",id:"fixture-document"}]) {
    const url=new URL(workspace.itineraryWorkspaceUrl(target),"https://example.test");
    assert.equal(url.pathname,"/admin/roteiros");
    assert.deepEqual(workspace.itineraryTarget(url.search),target);
  }
  assert.equal(workspace.itineraryTarget("viagem=bad"),null);
  assert.equal(workspace.itineraryTarget("viagem=bad&documento=valid"),null);
  const independentId="aabbccdd-ffff-4987-bbbb-ffeeddccbbaa";
  assert.deepEqual(workspace.prepareStandaloneItinerary(independentId,"  Japão  ","  Visitar Kyoto  "),
    {_id:"drafts."+independentId,_type:"roteiro",title:"Japão",notes:"Visitar Kyoto"});
  assert.throws(()=>workspace.prepareStandaloneItinerary(independentId,"   ",""),TypeError);
  assert.throws(()=>workspace.prepareStandaloneItinerary("bad/id","Japão",""),TypeError);
  assert.deepEqual(workspace.standaloneDocuments([
    {_id:independentId,title:"Publicado"},{_id:"drafts."+independentId,title:"Rascunho"},
    {_id:"versions.release.test",title:"Versão"},
  ]),[{id:independentId,title:"Rascunho",draft:true}]);
  {
  const fileKey = independentId+".pdf";
  const {itinerarySourceFormat,uploadItinerarySource,attachItinerarySource}=load("src/lib/itinerary-source-upload.ts",{
    "@/sanity/studio-fetch":{studioFetch:async (_client,url,options)=>{
      assert.equal(url,"/api/itinerary-source?extension=pdf");
      assert.equal(options.method,"POST");
      assert.equal(await options.body.text(),"%PDF-fixture");
      return Response.json({key:fileKey},{status:201});
    }},
  });
  const file = new File(["%PDF-fixture"],"teste.PDF",{type:"application/pdf"});
  assert.equal(itinerarySourceFormat(file),"pdf");
  assert.throws(()=>itinerarySourceFormat({name:"teste.pdf",size:4*1024*1024+1}),TypeError);
  assert.throws(()=>itinerarySourceFormat({name:"teste.html",size:200}),TypeError);
  assert.deepEqual(await uploadItinerarySource({},file),{key:fileKey});
  let draft={_id:"drafts."+independentId,_type:"roteiro",_rev:"r1",title:"Japão"};
  let patches=0, newDraft=null;
  const published={_id:independentId,_type:"roteiro",_rev:"p1",title:"Japão",notes:"Manter"};
  const client={withConfig(options){assert.deepEqual(options,{useCdn:false,perspective:"raw"});return this;},
    getDocuments:async ids=>{assert.deepEqual(ids,["drafts."+independentId,independentId]);return [draft,published];},
    patch(id){assert.equal(id,"drafts."+independentId); const operation={
      ifRevisionId(rev){assert.equal(rev,"r1");return this;},
      set(change){assert.deepEqual(change,{privateSource:fileKey});return this;},
      async commit(){patches++;draft={...draft,privateSource:fileKey};},
    };return operation;},
    createIfNotExists:async doc=>{newDraft=doc;return doc;},
  };
  await attachItinerarySource(client,independentId,fileKey);
  await attachItinerarySource(client,independentId,fileKey);
  assert.equal(patches,1);
  assert.equal(draft.title,"Japão");
  await assert.rejects(attachItinerarySource(client,independentId,independentId+".txt"),/noutro separador/);
  draft=null;
  await attachItinerarySource(client,independentId,fileKey);
  assert.deepEqual(newDraft,{_id:"drafts."+independentId,_type:"roteiro",title:"Japão",notes:"Manter",privateSource:fileKey});
  assert.equal(published.privateSource,undefined);
  }
  assert.equal((await call("load-facts",{})).facts,null);
  await call("extract-facts",{key:"synthetic.txt"},401,false);
  assert.equal((await call("render-draft",{title:"Teste"},409)).code,"facts_required");
  assert.equal(calls.length,0);
  mode="extraction quota";
  const blockedExtract=await call("extract-facts",{key:"synthetic.txt"},429);
  assert.equal(blockedExtract.stage,"facts"); assert.equal(saved.size,0);
  mode="";
  const extracted=(await call("extract-facts",{key:"synthetic.txt"})).facts;
  assert.match(extracted.resumo,/\[email omitido\]/); assert.equal(calls.length,2);
  assert.equal(calls[1].options.task,"extraction"); assert.ok(calls[1].extract);
  assert.deepEqual((await call("load-facts",{})).facts,extracted);
  const amended={...extracted,resumo:"Dia 19 Lantau; Macau no dia 20 de ferry."};
  await call("save-facts",{facts:{...amended,partida:"2027-02-31"}},422);
  assert.deepEqual(saved.get("fixture-document"),extracted);
  await call("save-facts",{facts:amended}); assert.equal(calls.length,2);
  mode="writing quota";
  const blockedWrite=await call("render-draft",{title:"Teste",facts:extracted},429);
  assert.equal(blockedWrite.code,"provider_quota"); assert.equal(blockedWrite.stage,"plan");
  assert.equal(calls.length,8,"check each available pool at most once");
  assert.equal(calls[2].options.model,"gemini-helium"); assert.equal(calls[2].options.thinkingLevel,undefined);
  assert.equal(calls[2].options.timeoutMs,55_000);
  assert.match(calls[2].prompt,/Dia 19 Lantau/); assert.deepEqual(saved.get("fixture-document"),amended);
  mode="writing timeout";
  const timedOut=await call("render-draft",{title:"Teste"},504);
  assert.match(timedOut.error,/não respondeu a tempo.*guardados/);
  assert.deepEqual(saved.get("fixture-document"),amended);
  assert.equal(draftWrites,0);
  mode="";
  const {draft}=await call("render-draft",{title:"Teste"});
  assert.equal(draft.itinerary.days[1].date,"2027-04-20"); assert.equal(calls.length,12);
  assert.equal(reads,2); assert.equal(draftWrites,0); assert.equal(pdf+word,0);
  await call("preview",{draft}); await call("word",{draft});
  assert.equal(calls.length,12); assert.equal(pdf,1); assert.equal(word,1);
  const candidate=load("src/lib/itinerary-draft.ts").parseItineraryDraft(draft);
  candidate.itinerary.title="Confidential cover";
  candidate.itinerary.days[0].morning=["Museu · secret@example.org"];
  const issue={day:2,problem:"Museu repetido",suggestion:"Visita o jardim"};
  qualityResponse={issues:[issue,issue]};
  await call("quality-review",{draft:candidate},401,false);
  assert.equal(checks.length,0);
  assert.deepEqual(await call("quality-review",{draft:candidate}),{issues:[issue]});
  assert.equal(checks[0].options.task,"quality");
  assert.doesNotMatch(checks[0].prompt,/Confidential|secret|Lantau/);
  assert.match(checks[0].prompt,/Museu/);
  qualityResponse={issues:[{...issue,day:3}]};
  await call("quality-review",{draft:candidate},503);
  qualityResponse=quota();
  await call("quality-review",{draft:candidate},429);
  assert.deepEqual(saved.get("fixture-document"),amended);
  assert.equal(draftWrites,0);
  const long={...amended,partida:"2027-06-15",regresso:"2027-07-02"};
  await call("save-facts",{facts:long});
  assert.deepEqual((await call("load-facts",{title:"Japão"})).progress,{done:0,total:3});
  mode="blocks";
  assert.deepEqual((await call("render-draft",{title:"Japão"})).progress,{done:1,total:3});
  mode="writing timeout";
  await call("render-draft",{title:"Japão"},504);
  mode="writing unavailable";
  const unavailable=await call("render-draft",{title:"Japão"},503);
  assert.equal(unavailable.code,"provider_unavailable");
  assert.match(unavailable.error,/temporariamente indisponível/);
  assert.deepEqual((await call("load-facts",{title:"Japão"})).progress,{done:1,total:3});
  mode="blocks";
  assert.deepEqual((await call("render-draft",{title:"Japão"})).progress,{done:2,total:3});
  const final=await call("render-draft",{title:"Japão"});
  assert.equal(final.draft.itinerary.days.length,18);
  assert.equal(final.draft.itinerary.days.at(-1).number,18);
  assert.equal(final.draft.itinerary.days.at(-1).date,"2027-07-02");
  assert.deepEqual(final.progress,{done:3,total:3});
  const callsBeforeOpen=calls.length;
  assert.deepEqual(await call("render-draft",{title:"Japão"}),final);
  assert.equal(calls.length,callsBeforeOpen);
  assert.equal(draftWrites,0);
  assert.deepEqual((await call("load-facts",{title:"Japão",notes:"new notes"})).progress,{done:0,total:3});
  assert.deepEqual((await call("render-draft",{title:"Japão",restart:true})).progress,{done:1,total:3});
  // Continue a legacy run without discarding its first six days.
  mode="short";
  const legacy=await call("render-draft",{title:"Japão",batchDays:3});
  assert.deepEqual(legacy.progress,{done:1,total:3,partialDays:3});
  assert.match(calls.at(-1).prompt,/Usa exatamente estas datas, na mesma ordem: 2027-06-21, 2027-06-22, 2027-06-23/);
  const journey={...amended,partida:"2027-04-06",regresso:"2027-04-22",dias_transito:["2027-04-06","2027-04-07","2027-04-11","2027-04-14","2027-04-17","2027-04-21","2027-04-22"]};
  const options={title:"China",batchDays:3};
  await call("save-facts",{facts:journey});
  const firstBatch=await call("render-draft",options);
  assert.deepEqual(firstBatch.progress,{done:0,total:3,partialDays:3});
  assert.ok(firstBatch.continuation);
  const next={...options,continuation:firstBatch.continuation};
  mode="writing timeout";
  assert.equal((await call("render-draft",next,504)).code,"plan_timeout");
  assert.deepEqual((await call("load-facts",options)).progress,firstBatch.progress);
  mode="short";
  const single=await call("render-draft",{...options,batchDays:1});
  assert.match(calls.at(-1).prompt,/Usa exatamente estas datas, na mesma ordem: 2027-04-09\./);
  assert.deepEqual(single.progress,{done:0,total:3,partialDays:4});
  const beforeStale=calls.length;
  await call("render-draft",next,409);
  assert.equal(calls.length,beforeStale);
  let result=await call("render-draft",{...options,continuation:single.continuation});
  assert.deepEqual(result.progress,{done:1,total:3});
  for(let n=0;n<4;n++) result=await call("render-draft",{...options,continuation:result.continuation});
  assert.deepEqual(result.progress,{done:3,total:3});
  assert.deepEqual(result.draft.itinerary.days.map(d=>d.date),Array.from({length:17},(_,i)=>"2027-04-"+String(i+6).padStart(2,"0")));
  assert.deepEqual(result.draft.itinerary.days.map(d=>d.number),Array.from({length:17},(_,i)=>i+1));
  assert.deepEqual(saved.get("fixture-document"),journey);
  assert.equal(draftWrites,0);
  const completedCalls=calls.length;
  assert.deepEqual(await call("render-draft",options),result);
  assert.equal(calls.length,completedCalls);
  for(const status of [404,410,429]){
    const before=calls.length;
    failures.push(status);
    await call("render-draft",{...options,title:"Full batch "+status});
    assert.equal(calls.length,before+2);
    assert.notEqual(calls.at(-1).options.model,calls.at(-2).options.model);
    assert.match(calls.at(-1).prompt,/2027-04-06, 2027-04-07, 2027-04-08/);
  }
  // A transient failure must be handled within the same request, before saving anything.
  for(const [index,failuresToInject] of [[503],[504],["abort"],["invalid"],[503,504]].entries()) {
    const title="Recovery "+index;
    const before=calls.length;
    failures.push(...failuresToInject);
    const recovered=await call("render-draft",{...options,title});
    assert.deepEqual(recovered.progress,{done:0,total:3,partialDays:1});
    const attempts=calls.slice(before);
    assert.deepEqual(attempts.map(c=>c.options.model),
      ["gemini-helium","gemini-4-hydrogen","gemini-3.8-flash"].slice(0,failuresToInject.length+1));
    assert.ok(attempts.reduce((sum,c)=>sum+c.options.timeoutMs,0)<120_000);
    assert.match(attempts[0].prompt,/2027-04-06, 2027-04-07, 2027-04-08/);
    assert.match(attempts.at(-1).prompt,/Usa exatamente estas datas, na mesma ordem: 2027-04-06\./);
    const continued=await call("render-draft",{...options,title,continuation:recovered.continuation});
    assert.equal(continued.progress.partialDays,4);
    assert.match(calls.at(-1).prompt,/Usa exatamente estas datas, na mesma ordem: 2027-04-07, 2027-04-08, 2027-04-09/);
    const checkpoint=structuredClone(runs.get("fixture-document"));
    const previousCount=calls.length;
    failures.push(403);
    await call("render-draft",{...options,title,continuation:continued.continuation},502);
    assert.equal(calls.length,previousCount+1);
    assert.deepEqual(runs.get("fixture-document"),checkpoint);
    assert.deepEqual(saved.get("fixture-document"),journey);
    assert.equal(draftWrites,0);
  }
  // Resume two six-day parts generated by an older editor. Quota cannot change the run.
  const legacyOptions={...options,title:"Cross-version"};
  for(let n=0;n<4;n++) await call("render-draft",legacyOptions);
  const automatic={...legacyOptions,continuous:true};
  const storedRun=structuredClone(runs.get("fixture-document"));
  const atTwelve=(await call("load-facts",automatic)).dayProgress;
  assert.equal(atTwelve.savedDays,12);
  const used=calls.length;
  mode="writing quota";
  const request13={...automatic,continuation:atTwelve.cursor};
  await call("render-draft",request13,429);
  assert.equal(calls.length,used+6);
  assert.deepEqual(runs.get("fixture-document"),storedRun);
  assert.deepEqual((await call("load-facts",automatic)).dayProgress,atTwelve);
  mode="short";
  const fifteen=await call("render-draft",request13);
  assert.equal(fifteen.dayProgress.savedDays,15);
  assert.match(calls.at(-1).prompt,/Usa exatamente estas datas, na mesma ordem: 2027-04-18, 2027-04-19, 2027-04-20/);
  await call("render-draft",request13,409);
  const seventeen=await call("render-draft",{...automatic,continuation:fifteen.dayProgress.cursor});
  assert.equal(seventeen.dayProgress.savedDays,17);
  assert.deepEqual(seventeen.draft.itinerary.days.map(d=>d.date),result.draft.itinerary.days.map(d=>d.date));
  assert.deepEqual(runs.get("fixture-document").parts.slice(0,2),storedRun.parts);
  assert.equal(calls.length,used+8);
  assert.equal(draftWrites,0);
  for (const duration of [1,2,3,4,6,7,12,17,24]) {
    const data={...journey,regresso:"2027-04-"+String(duration+5).padStart(2,"0"),dias_transito:[]};
    await call("save-facts",{facts:data});
    const auto={...automatic,title:"Demo "+duration};
    let current=await call("load-facts",auto);
    assert.equal(current.dayProgress.savedDays,0);
    for(let i=0;i<duration && !current.draft;i+=3) {
      current=await call("render-draft",{...auto,continuation:current.dayProgress.cursor});
      assert.equal(current.dayProgress.savedDays,Math.min(i+3,duration));
      if(duration>6) {
        if(i===0) assert.ok(calls.at(-1).options.schema.properties.plano);
        else assert.match(calls.at(-1).prompt,/Segue este plano global.*Esboço global de teste/);
      }
    }
    assert.equal(current.draft.itinerary.days.length,duration);
    const count=calls.length;
    const reopened=await call("load-facts",auto);
    assert.equal(reopened.dayProgress.savedDays,duration);
    const same=await call("render-draft",{...auto,continuation:reopened.dayProgress.cursor});
    assert.deepEqual(same.draft,current.draft);
    assert.equal(calls.length,count);
  }
  console.log("One-click generation, 1–24 days, quota at day 13, legacy resume and reopening passed.");
  console.log("503/504, abort and malformed plan failover, continuation and permission checks passed.");
  console.log("17 consecutive days, legacy checkpoints, 504 recovery, stale continuation and reopening passed.");
  console.log("Itinerary stages: persistence, quota, Japan 18-day block planning, timeout recovery and export checks passed.");
})().catch(error=>{console.error(error);process.exitCode=1;});
