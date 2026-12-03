const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const JSZip = require("jszip");
const Module = require("node:module");
const ts = require("typescript");
if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "dot-itinerary-groq-free") {
    console.log("itinerary_groq15 skipped");
    process.exit(0);
}
if (!process.env.GROQ_API_KEY) {
    console.log("itinerary_groq15 blocked: missing preview credential");
    process.exit(0);
}
const root=path.resolve(__dirname,"..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"groq-itinerary-preview-"));
const draftFile=path.join(temp,"draft.json");
const progressFile=path.join(temp,"progress.json");
const quotaWaits=[];
const testDeadline=Date.now()+285_000;

require.extensions[".ts"]=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
}).outputText,file);
function strictSchema(schema){
    if(schema.type==="object"){
        const properties=Object.fromEntries(Object.entries(schema.properties).map(([k,v])=>[k,strictSchema(v)]));
        return {...schema,properties,required:Object.keys(properties),additionalProperties:false};
    }
    if(schema.type==="array")return {...schema,items:strictSchema(schema.items)};
    return schema;
}
async function generate(prompt,options){
    const isFacts=options.maxTokens===4200;
    const isControl=options.control===true;
    const isChunk=options.chunk===true;
    const body={
        model,messages:[{role:"user",content:prompt}],reasoning_effort:"none",reasoning_format:"hidden",
        max_completion_tokens:isFacts?950:isControl?1700:isChunk?4600:5500,temperature:0.3,
        response_format:{type:"json_schema",json_schema:{name:isFacts?"travel_facts":"itinerary",strict:true,schema:strictSchema(options.schema)}},
    };
    for(let i=0;i<4;i++){
        const response=await fetch("https://api.groq.com/openai/v1/chat/completions",{
            method:"POST",headers:{authorization:`Bearer ${process.env.GROQ_API_KEY}`,"content-type":"application/json"},
            body:JSON.stringify(body),signal:AbortSignal.timeout(45_000),
        });
        if(!response.ok){
            const retry=Number(response.headers.get("retry-after"));
            if(response.status===429 && i<3 && quotaWaits.length<7 && !(retry>65)){
                const seconds=i>0?Math.max(62,Math.ceil(retry)+1):retry>0?Math.max(8,Math.ceil(retry)+2):62;
                if(Date.now()+seconds*1000>=testDeadline)throw Object.assign(new Error('Preview time budget reached'),{status:429});
                const completed=fs.existsSync(progressFile)?JSON.parse(fs.readFileSync(progressFile,"utf8")).length:0;
                quotaWaits.push({seconds,completed});
                console.log("itinerary_groq_progress",JSON.stringify({quotaWait:seconds,completed}));
                await new Promise(resolve=>setTimeout(resolve,seconds*1000));continue;
            }
            const data=await response.json().catch(()=>({}));
            const e=data.error??{};
            const raw=typeof e.message==="string"?e.message:"";
            const kind=/max.completion|token.limit|token budget|truncat|finish.reason/i.test(raw)?"token-budget"
                : /json|schema|validat/i.test(raw)?"structured-output"
                : /unsupported|not supported|invalid parameter/i.test(raw)?"unsupported-parameter":"other";
            const code=typeof e.code==="string"&&/^[a-z0-9_]{1,60}$/i.test(e.code)?e.code:undefined;
            throw Object.assign(new Error("Groq request failed"),{status:response.status,providerCode:code,kind,
                failedGenerationChars:typeof e.failed_generation==="string"?e.failed_generation.length:0});
        }
        const data=await response.json(), choice=data.choices?.[0];
        if(choice?.finish_reason==="length")throw new RangeError("Groq response reached the test token limit");
        if(!choice?.message?.content)throw new Error("Missing Groq response");
        return choice.message.content;
    }
    throw new Error("Groq free-tier limit");
}
const original=Module._load;
const model="qwen/qwen3.8-27b";
const data=`Proposta fictícia de teste. Viagem de 7 a 21 de abril de 2027, inclusive.
07 abril: partida de Lisboa às 09:00 e chegada ao Porto às 12:00. Check-in no Hotel Fictício A, Porto, 07–12 abril.
Dias 08 a 11: visitas no Porto e arredores. Sugestões do viajante: Ribeira, Clérigos, Serralves, passeio em Gaia.
12 abril: mudança do Porto para Coimbra, check-out no Porto e check-in no Hotel Fictício B, Coimbra, 12–16 abril.
Dias 13 a 15: Coimbra, com Universidade, Jardim Botânico, Santa Clara e Conímbriga como sugestões.
16 abril: mudança de Coimbra para Lisboa, check-out em Coimbra e check-in no Hotel Fictício C, Lisboa, 16–21 abril.
Dias 17 a 20: Lisboa, com Belém, Alfama e Parque das Nações como sugestões; inclui uma excursão a Sintra.
21 abril: check-out em Lisboa às 11:00 e fim da viagem às 16:00.
Nenhum transporte intermédio confirmado nem horários a inventar.`;

const calls=[];
function capture(call,e){
    call.provider=Number.isInteger(e?.status)?e.status:"local-error";
    call.errorName=e instanceof Error?e.name:"unknown";
    call.code=e?.providerCode;
    call.kind=e?.kind;
    call.failedGenerationChars=e?.failedGenerationChars;
}
async function generatePlanInChunks(prompt,options){
    const schedule=prompt.match(/Usa exatamente estas datas, na mesma ordem: ([0-9, -]+)\./);
    if(!schedule)throw new Error("Cannot identify plan dates");
    const dates=schedule[1].split(", ");
    fs.writeFileSync(progressFile,"[]",{mode:0o600});
    for(let i=0;i<dates.length;i+=5){
        const plans=JSON.parse(fs.readFileSync(progressFile,"utf8"));
        const selected=dates.slice(i,i+5);
        let scoped=prompt.replace(schedule[0],`Neste bloco, devolve dias apenas para estas datas, na mesma ordem: ${selected.join(", ")}.`)
            .replace(/Desenvolve obrigatoriamente um dia completo de visita, com pelo menos cinco paragens, para cada uma destas datas: ([0-9, -]+)\./,
                (_,v)=>`Neste bloco, desenvolve um dia de visita completo com cinco a seis paragens para estas datas: ${v.split(", ").filter(d=>selected.includes(d)).join(", ")}.`)
            .replace("seis a oito paragens concretas","cinco paragens concretas")
            .replace("duas frases, cerca de 25 a 40 palavras, abaixo de 500 caracteres", "uma frase concreta de 15 a 25 palavras, abaixo de 170 caracteres");
        scoped+=`\nFecha o JSON depois de ${selected.at(-1)}. A viagem inteira é de ${dates[0]} a ${dates.at(-1)}: em percurso devolve o percurso global, mas em dias só as cinco datas pedidas. Por dia de visita, dá cinco paragens com uma frase útil cada; usa até 150 caracteres em destaque e logistica. Usa no máximo uma alternativa curta. Para almoço, jantar e lanche, privilegia um nome verificável e mantém descrições em até 90 caracteres. Usa apenas segmentos de transporte pertinentes. Mantém dicas e introdução breves. Evita repetir paragens entre datas próximas.`;
        const call={stage:"plan-chunk",dates:selected.length,model};calls.push(call);
        try {
            const response=JSON.parse(await generate(scoped,{...options,chunk:true}));
            if(!Array.isArray(response.dias)||response.dias.length!==selected.length||response.dias.some((day,j)=>day.data!==selected[j]))throw new Error("Chunk dates differ from request");
            call.provider="ok";plans.push(response);
            fs.writeFileSync(progressFile,JSON.stringify(plans),{mode:0o600});
            console.log("itinerary_groq_progress",JSON.stringify({completed:plans.length,days:plans.flatMap(x=>x.dias).length}));
        } catch(e){capture(call,e);throw e;}
    }
    const plans=JSON.parse(fs.readFileSync(progressFile,"utf8"));
    const first=plans[0];
    return JSON.stringify({...first,dias:plans.flatMap(x=>x.dias),dicas:[...new Set(plans.flatMap(x=>x.dicas))].slice(0,12)});
}
Module._load=function(id,parent,main){
    if(id==="@/lib/studio-request")return {authorizeTool:async()=>null,studioJson:r=>r.json()};
    if(id==="@/lib/itinerary-source")return {
        loadPrivateSource:async()=>Buffer.from(data),sourceExtension:()=>"txt",
        privateItineraryDraft:async(id,draft)=> {
            if(draft)fs.writeFileSync(draftFile,draft,{mode:0o600});
            return fs.existsSync(draftFile)?JSON.parse(fs.readFileSync(draftFile,"utf8")):null;
        },
    };
    if(id==="@/lib/gemini")return {generateText:async (prompt, options)=>{
        const isFacts=options.maxTokens===4200;
        if(!isFacts){
            try { return await generatePlanInChunks(prompt,options); }
            catch { throw new Error("Groq chunk test stopped"); }
        }
        const call={stage:"facts",model};calls.push(call);
        try {
            const answer=await generate(prompt,options);
            call.provider="ok";return answer;
        }catch(e){
            capture(call,e);
            throw new Error("Groq test stopped");
        }
    }};
    if(id==="@/lib/itinerary-images")return {loadItineraryPhotos:async(cover,days)=>Array(days.length+1).fill(null)};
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
    let saved=false,reopened=false;let pdf=null,word=null;
    if(exactDates){
        const write=await request("save",{draft});saved=write.status===200;
        const read=await request("load");const restored=(await read.json()).draft;
        reopened=read.status===200&&saved&&JSON.stringify(restored)===JSON.stringify((await write.json()).draft);
        if(reopened){
            const pv=await request("preview",{draft:restored});const b=Buffer.from(await pv.arrayBuffer());
            const pages=(b.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length;
            pdf={status:pv.status,valid:pv.status===200&&b.subarray(0,5).toString()==="%PDF-"&&pages>=15,pages,bytes:b.length};
            const dw=await request("exportWord",{draft:restored});const w=Buffer.from(await dw.arrayBuffer());
            word={status:dw.status,valid:false,linkedRestaurants:0,bytes:w.length};
            if(dw.status===200){
                const zip=await JSZip.loadAsync(w),xml=await zip.file("word/document.xml").async("string");
                const rel=await zip.file("word/_rels/document.xml.rels").async("string");
                word.linkedRestaurants=(rel.match(/google\.com\/maps/g)||[]).length;
                word.valid=xml.includes("Portugal em 15 dias") && restored.itinerary.days.every(d=>xml.includes(d.title.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")));
            }
        }
    }
    console.log("itinerary_groq15",JSON.stringify({
        calls,status:response.status,days:days.length,exactDates,minimumActivities,saved,reopened,pdf,word,quotaWaits,elapsedMs:Date.now()-start,
        failure:response.status!==200?result.error:undefined,
    }));
})().catch(err=>{console.log("itinerary_groq15 local failure",err instanceof Error?err.name:"unknown");process.exitCode=1;}).finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
