// One-off preview build test. No server, customer data or persistent storage.
const ts=require('typescript'),fs=require('fs');
function load(file,mocks={},env={}){
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
 const mod={exports:{}};
 new Function('module','exports','require','process',code)(mod,mod.exports,k=>mocks[k]??require(k),{env,cwd:process.cwd});
 return mod.exports;
}
async function probe() {
 const facts={partida:'2028-05-01',regresso:'2028-05-06',dias_transito:['2028-05-01','2028-05-02','2028-05-06'],alojamentos:[{nome:'Hotel de Exemplo',entrada:'2028-05-02',saida:'2028-05-06'}],resumo:'Viagem de exemplo a Portugal e Espanha. Dia 1 voo para Lisboa, chegada às 08h do dia 2. Dias 3 a 5 em Lisboa com visitas culturais. Dia 6 comboio para o Porto e regresso a casa. Sem horários confirmados.'};
 const draft=load('src/lib/itinerary-draft.ts');
 const gemini=load('src/lib/gemini.ts',{},process.env);
 const runs=new Map();
 const route=load('src/app/api/generate-itinerary/route.ts',{
  'next/server':{NextResponse:Response},'@/lib/studio-request':{studioJson:q=>q.json(),authorizeTool:async()=>null},
  '@/lib/itinerary-source':{sourceExtension:()=>null,privateItineraryFacts:async()=>facts,privateItineraryRun:async(id,data)=>data?runs.set(id,JSON.parse(data)):runs.get(id)??null},
  '@/lib/itinerary-images':{},'@/lib/itinerary-pdf':{},'@/lib/itinerary-word':{},'@/lib/itinerary-draft':draft,
  '@/lib/gemini':{generateText:async(p,o)=>{
    if(force){force=false;console.log('ROUTE_QA simulate primary outage');throw Object.assign(new Error('Simulated outage'),{status:503})}
    return gemini.generateText(p,o)
  }}
 });
 let continuation,force=false;
 for(let i=0;i<6;i++) {
 const start=Date.now();
 const result=await route.POST(new Request('https://example.invalid/',{method:'POST',body:JSON.stringify({draftId:'demo',operation:'render-draft',batchDays:3,continuation,title:'Demonstração'})}));
 const data=await result.json();
 console.log('ROUTE_QA',i,'status',result.status,'days',data.progress?.partialDays||0,'ms',Date.now()-start);
 if(!result.ok) break;
 if(data.draft) {
   const d=draft.parseItineraryDraft(data.draft);
   console.log('ROUTE_QA verified', d.itinerary.days.length, 'unique',new Set(d.itinerary.days.map(d=>d.date)).size);
   break;
 }
 if(!data.continuation) break;
 continuation=data.continuation;
 if(i===0&&data.progress.partialDays===3)force=true;
 }
}
if(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='codex/itinerary-recovery-test-20261214'){
 probe().catch(e=>console.log('ROUTE_QA unexpected',e.name));
}
