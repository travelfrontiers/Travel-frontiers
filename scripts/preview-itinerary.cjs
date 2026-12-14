// One-off preview build test. No server, customer data or persistent storage.
const ts=require('typescript'),fs=require('fs');
function load(file,mocks={},env={}){
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
 const mod={exports:{}};
 new Function('module','exports','require','process',code)(mod,mod.exports,k=>mocks[k]??require(k),{env,cwd:process.cwd});
 return mod.exports;
}
async function probe(model) {
 const facts={partida:'2028-05-01',regresso:'2028-05-17',dias_transito:['2028-05-01','2028-05-02','2028-05-06'],alojamentos:[{nome:'Hotel de Exemplo',entrada:'2028-05-02',saida:'2028-05-06'}],resumo:'Viagem de exemplo a Portugal e Espanha. Dia 1 voo para Lisboa, chegada às 08h do dia 2. Dias 3 a 5 em Lisboa com visitas culturais. Dia 6 comboio para o Porto. Sem horários confirmados.'};
 const draft=load('src/lib/itinerary-draft.ts');
 const gemini=load('src/lib/gemini.ts',{},process.env);
 const runs=new Map();
 const route=load('src/app/api/generate-itinerary/route.ts',{
  'next/server':{NextResponse:Response},'@/lib/studio-request':{studioJson:q=>q.json(),authorizeTool:async()=>null},
  '@/lib/itinerary-source':{sourceExtension:()=>null,privateItineraryFacts:async()=>facts,privateItineraryRun:async(id,data)=>data?runs.set(id,JSON.parse(data)):runs.get(id)??null},
  '@/lib/itinerary-images':{},'@/lib/itinerary-pdf':{},'@/lib/itinerary-word':{},'@/lib/itinerary-draft':draft,
  '@/lib/gemini':{generateText:async(p,o)=>gemini.generateText(p,{...o,timeoutMs:40000})}
 },{GEMINI_ITINERARY_WRITE_MODEL:model});
 const start=Date.now();
 const result=await route.POST(new Request('https://example.invalid/',{method:'POST',body:JSON.stringify({draftId:'demo',operation:'render-draft',batchDays:model==='gemini-3.1-flash-lite'?1:3,title:'Demonstração'})}));
 const data=await result.json();
 console.log('ROUTE_QA',model,'status',result.status,'days',data.progress?.partialDays||0,'ms',Date.now()-start);
}
if(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='codex/itinerary-sample-20261214'){
 (async()=>{for(const model of ['gemini-3.5-flash','gemini-2.5-flash','gemini-3.1-flash-lite'])await probe(model)})().catch(()=>console.log('ROUTE_QA unavailable'));
}
