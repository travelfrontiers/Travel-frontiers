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
const saved=new Map(),calls=[]; let reads=0,draftWrites=0,mode="",pdf=0,word=0;
const quota=()=>Object.assign(new Error("quota"),{status:429});
const route=load("src/app/api/generate-itinerary/route.ts",{
  "next/server":{NextResponse:Response}, "@google/genai":{ThinkingLevel:{LOW:"LOW"}},
  "@/lib/studio-request":{studioJson:req=>req.json(),authorizeTool:async req=>req.headers.has("authorized")?null:Response.json({}, {status:401})},
  "@/lib/itinerary-source":{sourceExtension:key=>typeof key==="string"&&key.endsWith(".txt")?"txt":null,
    loadPrivateSource:async()=>{reads++;return Buffer.from("Fonte sintética");},
    privateItineraryDraft:async(id,draft)=>draft?draftWrites++:{marker:"old"},
    privateItineraryFacts:async(id,facts)=>facts?(saved.set(id,JSON.parse(facts)),null):saved.get(id)??null},
  "@/lib/gemini":{generateText:async(prompt,options)=>{
    const extract=prompt.startsWith("Extrai"); calls.push({extract,options,prompt});
    if ((extract&&mode==="extraction quota")||(!extract&&mode==="writing quota")) throw quota();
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
  assert.equal(calls[1].options.model,"gemini-3.5-flash-lite"); assert.ok(calls[1].extract);
  assert.deepEqual((await call("load-facts",{})).facts,extracted);
  const amended={...extracted,resumo:"Dia 19 Lantau; Macau no dia 20 de ferry."};
  await call("save-facts",{facts:{...amended,partida:"2027-02-31"}},422);
  assert.deepEqual(saved.get("fixture-document"),extracted);
  await call("save-facts",{facts:amended}); assert.equal(calls.length,2);
  mode="writing quota";
  const blockedWrite=await call("render-draft",{title:"Teste",facts:extracted},429);
  assert.equal(blockedWrite.code,"provider_quota"); assert.equal(blockedWrite.stage,"plan");
  assert.equal(calls[2].options.model,"gemini-4-hydrogen"); assert.equal(calls[2].options.thinkingLevel,"LOW");
  assert.match(calls[2].prompt,/Dia 19 Lantau/); assert.deepEqual(saved.get("fixture-document"),amended);
  mode="";
  const {draft}=await call("render-draft",{title:"Teste"});
  assert.equal(draft.itinerary.days[1].date,"2027-04-20"); assert.equal(calls.length,4);
  assert.equal(reads,2); assert.equal(draftWrites,0); assert.equal(pdf+word,0);
  await call("preview",{draft}); await call("word",{draft});
  assert.equal(calls.length,4); assert.equal(pdf,1); assert.equal(word,1);
  console.log("Itinerary stages: navigation, auth, persistence, corrections, quota and export checks passed.");
})().catch(error=>{console.error(error);process.exitCode=1;});
