const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const JSZip = require("jszip");
const root = path.resolve(__dirname, "..");
const live = process.env.VERCEL_ENV === "preview" && process.env.VERCEL_GIT_COMMIT_REF === "dot-itinerary-gemini-blocks";
const mocked = process.argv.includes("--mock");
if (!live && !mocked) process.exit(0);
if (live && !process.env.GEMINI_API_KEY) {
    console.log("itinerary_blocks_test", JSON.stringify({ ok: false, blocker: "No preview Gemini credential" }));
    process.exit(0);
}
require.extensions[".ts"] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
}).outputText,file);
const original = Module._load;
const actualGenerate = require(path.join(root, "src/lib/gemini.ts")).generateText;
const dates=Array.from({length:15},(_,i)=>"2027-04-"+String(7+i).padStart(2,"0"));
const meal={nome:"Restaurante Exemplo",porque:"Prova local",morada:"",localidade:"Porto",preco:""};
const facts={partida:dates[0],regresso:dates.at(-1),resumo:"Portugal",dias_transito:[],alojamentos:[],visitas_previstas:[]};
const doc=`Proposta fictícia de teste. Viagem de 7 a 21 de abril de 2027, inclusive.
07 abril: partida de Lisboa às 09:00 e chegada ao Porto às 12:00. Check-in no Hotel Fictício A, Porto, 07–12 abril.
Dias 08 a 11: visitas no Porto e arredores. Sugestões do viajante: Ribeira, Clérigos, Serralves, passeio em Gaia.
12 abril: mudança do Porto para Coimbra, check-out no Porto e check-in no Hotel Fictício B, Coimbra, 12–16 abril.
Dias 13 a 15: Coimbra, com Universidade, Jardim Botânico, Santa Clara e Conímbriga como sugestões.
16 abril: mudança de Coimbra para Lisboa, check-out em Coimbra e check-in no Hotel Fictício C, Lisboa, 16–21 abril.
Dias 17 a 20: Lisboa, com Belém, Alfama e Parque das Nações como sugestões; inclui uma excursão a Sintra.
21 abril: check-out em Lisboa às 11:00 e fim da viagem às 16:00.
Nenhum transporte intermédio confirmado nem horários a inventar.`;
let draft=null, state=null, extraction=0, injected=false, now=Date.now();
const progress=[], calls=[];
if(mocked) Date.now=()=>now;
Module._load=function(id,parent,main){
    if(id==="@/lib/studio-request")return {authorizeTool:async()=>null,studioJson:r=>r.json()};
    if(id==="@/lib/itinerary-source")return {
        loadPrivateSource:async()=>Buffer.from(doc),sourceExtension:()=>"txt",
        privateItineraryDraft:async(id,value)=>value?(draft=value):draft&&JSON.parse(draft),
        privateItineraryProgress:async(id,value)=>value?(state=value):state&&JSON.parse(state),
    };
    if(id==="@/lib/itinerary-images")return {loadItineraryPhotos:async(cover,days)=>Array(days.length+1).fill(null)};
    if(id==="@/lib/gemini")return {generateText:async (prompt, options)=>{
        const isFacts=options.maxTokens===4200;
        const dayList=prompt.match(/Usa exatamente estas datas, na mesma ordem: ([0-9, -]+)\./)?.[1]?.split(", ")??[];
        const call={stage:isFacts?"facts":"plan",days:dayList.length,model:options.model};
        calls.push(call);
        try{
            if(isFacts)extraction++;
            if(!mocked) {
                if(calls.length>15)throw new Error("Bounded preview test");
                const response=await actualGenerate(prompt,options);call.status=200;return response;
            }
            if(isFacts){call.status=200;return JSON.stringify(facts)}
            if(dayList[0]===dates[5]&&!injected){
                injected=true;throw Object.assign(new Error("Simulated provider quota"),{status:429});
            }
            call.status=200;
            return JSON.stringify({introducao:"Portugal",capa_nome_ingles:"Porto",percurso:["Porto"],dicas:["Confirmar reservas"],dias:dayList.map(data=>({
                data,tipo:"visita",titulo_dia:"Porto "+data,local:"Porto",destaque:"Centro",logistica:"Metro",
                manha:["Ribeira — Explora.","Clérigos — Sobe."],tarde:["Sé — Visita.","Mercado — Passeia."],noite:["Foz — Caminha."],alternativas:[],
                sugestao_almoco:meal,sugestao_jantar:meal,sugestao_lanche:meal,imagem_nome_ingles:"Porto",transportes:[],
            }))});
        }catch(e){call.status=e.status??e.name;throw e;}
    }};
    if(id.startsWith("@/")) id=path.join(root,"src",id.slice(2));
    return original.call(this,id,parent,main);
};
(async()=>{
    const {POST}=require(path.join(root,"src/app/api/generate-itinerary/route.ts"));
    const request=(operation,more={})=>POST(new Request("https://example.test/itinerary",{
        method:"POST",body:JSON.stringify({operation,chunked:true,key:"fictional.txt",draftId:"diagnostic",title:"Portugal em 15 dias",...more}),
    }));
    const wait=ms=>mocked?(now+=ms,Promise.resolve()):new Promise(resolve=>setTimeout(resolve,ms));
    const started=Date.now(); let generated;
    for(let i=0;i<17 && Date.now()-started<350_000;i++){
        const response=await request("generate");
        const result=await response.json();
        if(response.status===202){
            progress.push(result.progress);
            console.log("itinerary_blocks_progress",JSON.stringify(result.progress));
            await wait(result.progress.retryMs+40);continue;
        }
        assert.equal(response.status,200,result.error);
        generated=result.draft;break;
    }
    assert.ok(generated,"No completed draft");
    assert.deepEqual(generated.itinerary.days.map(d=>d.date),dates);
    if(mocked){
        assert.equal(extraction,1);
        assert.deepEqual(calls.map(c=>c.days),[0,5,5,5,5]);
        assert.ok(progress.some(p=>p.status==="retry"&&p.completed===5));
        assert.equal((await request("generate")).status,200);
        assert.equal(calls.length,5,"Reopening cached generation must not invoke Gemini");
    }
    const save=await request("save",{draft:generated});assert.equal(save.status,200);
    const saved=(await save.json()).draft;
    const reopen=await request("load");assert.equal(reopen.status,200);
    const restored=(await reopen.json()).draft;
    assert.deepEqual(restored,saved);
    const preview=await request("preview",{draft:restored});assert.equal(preview.status,200);
    const pdf=Buffer.from(await preview.arrayBuffer());
    const pages=(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length;
    assert.ok(pdf.subarray(0,5).toString()==="%PDF-"&&pages>=15);
    const word=await request("exportWord",{draft:restored});assert.equal(word.status,200);
    const zip=await JSZip.loadAsync(Buffer.from(await word.arrayBuffer()));
    const rels=await zip.file("word/_rels/document.xml.rels").async("string");
    assert.ok(await zip.file("word/document.xml").async("string"));
    console.log("itinerary_blocks_test",JSON.stringify({ok:true,mocked,days:15,pages,word:true,maps:(rels.match(/google\.com\/maps/g)||[]).length,calls,progress,elapsedMs:Date.now()-started}));
})().catch(err=>{
    console.log("itinerary_blocks_test",JSON.stringify({ok:false,mocked,reason:err instanceof Error?err.message:"unknown",calls,progress}));
    if(mocked)process.exitCode=1;
});
