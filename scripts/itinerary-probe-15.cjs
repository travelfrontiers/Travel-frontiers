const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "dot-itinerary-lite15") {
    console.log("itinerary_lite15 skipped");
    process.exit(0);
}
if (!process.env.GEMINI_API_KEY) {
    console.log("itinerary_lite15 blocked: missing preview credential");
    process.exit(0);
}
const root=path.resolve(__dirname,"..");
require.extensions[".ts"]=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true},
}).outputText,file);
const generate=require(path.join(root,"src/lib/gemini.ts")).generateText;
const original=Module._load;
const model="gemini-3.5-flash-lite";
const data=`Proposta fictícia de teste. Viagem de 7 a 21 de abril de 2027, inclusive.
07 abril: partida de Lisboa às 09:00 e chegada ao Porto às 12:00. Check-in no Hotel Fictício A, Porto, 07–12 abril.
Dias 08 a 11: visitas no Porto e arredores. Sugestões do viajante: Ribeira, Clérigos, Serralves, passeio em Gaia.
12 abril: mudança do Porto para Coimbra, check-out no Porto e check-in no Hotel Fictício B, Coimbra, 12–16 abril.
Dias 13 a 15: Coimbra, com Universidade, Jardim Botânico, Santa Clara e Conímbriga como sugestões.
16 abril: mudança de Coimbra para Lisboa, check-out em Coimbra e check-in no Hotel Fictício C, Lisboa, 16–21 abril.
Dias 17 a 20: Lisboa, com Belém, Alfama e Parque das Nações como sugestões; inclui uma excursão a Sintra.
21 abril: check-out em Lisboa às 11:00 e fim da viagem às 16:00.
Nenhum transporte intermédio confirmado nem horários a inventar.`;
let stored=null;
const calls=[];
Module._load=function(id,parent,main){
    if(id==="@/lib/studio-request")return {authorizeTool:async()=>null,studioJson:r=>r.json()};
    if(id==="@/lib/itinerary-source")return {
        loadPrivateSource:async()=>Buffer.from(data),sourceExtension:()=>"txt",
        privateItineraryDraft:async(id,draft)=> draft ? (stored=JSON.parse(draft)) : stored,
    };
    if(id==="@/lib/gemini")return {generateText:async (prompt, options)=>{
        if(calls.length>=2 || options.model!==model)throw new Error("Bounded probe: two calls to the selected model only");
        const call={stage:calls.length===0?"facts":"plan",model:options.model};
        calls.push(call);
        try {
            const answer=await generate(prompt,options);
            call.provider="ok";return answer;
        }catch(e){
            call.provider=Number.isInteger(e?.status)?e.status:"local-error";
            call.errorName=e instanceof Error?e.name:"unknown";
            throw new Error("Probe stopped without retries");
        }
    }};
    if(/^@\/lib\/itinerary-(images|pdf|word)$/.test(id))return {};
    if(id.startsWith("@/"))id=path.join(root,"src",id.slice(2));
    return original.call(this,id,parent,main);
};
(async()=>{
    const {POST}=require(path.join(root,"src/app/api/generate-itinerary/route.ts"));
    const request=(operation,more={})=>POST(new Request("https://example.test/itinerary",{
        method:"POST",body:JSON.stringify({operation,key:"fictional.txt",draftId:"diagnostic",title:"Portugal em 15 dias",...more}),
    }));
    const start=Date.now();
    const response=await request("generate");
    const result=await response.json();
    const draft=result.draft;
    const days=draft?.itinerary.days??[];
    const exactDates=days.length===15&&days.every((d,i)=>d.date===`2027-04-${String(7+i).padStart(2,"0")}`);
    const fullVisits=days.filter((d,i)=>i>0&&i<14&&!draft.transitDates.includes(d.date));
    const minimumActivities=fullVisits.length?Math.min(...fullVisits.map(d=>d.morning.length+d.afternoon.length+d.evening.length)):0;
    let saved=false,reopened=false;
    if(exactDates){
        const write=await request("save",{draft});saved=write.status===200;
        const read=await request("load");const restored=(await read.json()).draft;
        reopened=read.status===200&&saved&&JSON.stringify(restored)===JSON.stringify(stored);
    }
    console.log("itinerary_lite15",JSON.stringify({
        calls,status:response.status,days:days.length,exactDates,minimumActivities,saved,reopened,elapsedMs:Date.now()-start,
        failure:response.status!==200?result.error:undefined,
    }));
})().catch(err=>{console.log("itinerary_lite15 local failure",err instanceof Error?err.name:"unknown");process.exitCode=1;});
