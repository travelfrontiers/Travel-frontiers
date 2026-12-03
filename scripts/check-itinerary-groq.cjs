const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), Module = require("node:module"), ts = require("typescript");
const root = path.resolve(__dirname, ".."), original = Module._load;
for (const suffix of [".ts", ".tsx"]) require.extensions[suffix] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
}).outputText,f);
process.env.VERCEL_ENV="production";
process.env.GROQ_API_KEY="mock";
let clock=Date.now();Date.now=()=>clock;
const dates=Array.from({length:15},(_,i)=>"2027-04-"+String(7+i).padStart(2,"0"));
const meal={nome:"Café Exemplo",porque:"Prova local",morada:"",localidade:"Porto",preco:""};
const facts={partida:dates[0],regresso:dates.at(-1),resumo:"Portugal",dias_transito:[],alojamentos:[],visitas_previstas:[]};
let state=null, draft=null, factsRead=0, interrupted=false;
const batches=[], urls=[], photoRequests=[];
const source=("Passeio público em Portugal.\n".repeat(850))+"\nNome do cliente: Pessoa Teste\nEmail: pessoa@example.test\nPNR: AB12CD\n";
Module._load=function(id,parent,main){
    if(id==="@/lib/studio-request")return {authorizeTool:async r=>r.headers.get("authorization")==="Bearer isolated"?null:new Response("No access",{status:401}),studioJson:r=>r.json()};
    if(id==="@/lib/itinerary-source")return {
        sourceExtension:()=>"txt",loadPrivateSource:async()=>Buffer.from(source),
        privateItineraryProgress:async(id,value)=>value?(state=value):state&&JSON.parse(state),
        privateItineraryDraft:async(id,value)=>value?(draft=value):draft&&JSON.parse(draft),
    };
    if(id==="./studio-request"&&parent.filename.endsWith("/itinerary-images.ts"))return {readBounded:async stream=>Buffer.from(await new Response(stream).arrayBuffer())};
    if(id.startsWith("@/"))id=path.join(root,"src",id.slice(2));
    return original.call(this,id,parent,main);
};
function candidate(id,license="CC BY 4.0"){
    return {imageinfo:[{thumburl:"https://upload.wikimedia.org/"+id+".jpg",thumbwidth:800,thumbheight:540,
        descriptionurl:"https://commons.wikimedia.org/wiki/File:"+id+".jpg",
        extmetadata:{Artist:{value:"Exemplo"},LicenseShortName:{value:license},LicenseUrl:{value:"https://creativecommons.org/licenses/by/4.0/"}}}]};
}
global.fetch=async (url,options)=>{
    const u=new URL(String(url));urls.push(u.hostname);
    if(u.host==="api.groq.com"){
        const body=JSON.parse(options.body),prompt=body.messages[0].content;
        assert.equal(body.model,"qwen/qwen3.8-27b");
        assert.ok(body.response_format.json_schema.strict);
        assert.equal(body.response_format.json_schema.schema.additionalProperties,false);
        assert.doesNotMatch(prompt,/Pessoa Teste|pessoa@example.test|AB12CD|999888777/);
        let result;
        if(body.response_format.json_schema.name==="travel_facts"){
            factsRead++;assert.ok(prompt.length<14000);
            result={...facts,partida:factsRead===1?dates[0]:"",regresso:factsRead===3?dates.at(-1):""};
        }else{
            const selected=prompt.match(/Gera exatamente estes dias, sem omissões ou dias extra: ([0-9, -]+)\./)[1].split(", ");
            assert.ok(selected.length<=3);
            batches.push(selected);
            if(selected[0]===dates[3]&&!interrupted){
                interrupted=true;return Response.json({}, {status:429,headers:{"retry-after":"9"}});
            }
            result={introducao:"Portugal",capa_nome_ingles:"Capa Monumento",percurso:["Porto"],dicas:[],
                dias:selected.map(data=>({data,tipo:"visita",titulo_dia:"Porto "+data,local:"Porto",destaque:"Centro",logistica:"Metro",
                    manha:["Ribeira — Explora.","Clérigos — Sobe."],tarde:["Sé — Visita.","Mercado — Passeia."],noite:["Foz — Caminha."],alternativas:[],
                    sugestao_almoco:meal,sugestao_jantar:meal,sugestao_lanche:meal,imagem_nome_ingles:"Porto "+data,transportes:[],
                }))};
        }
        return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(result)}}]});
    }
    if(u.host==="commons.wikimedia.org"){
        const q=u.searchParams.get("gsrsearch");photoRequests.push(q);
        if(q==="Ponte by night filetype:bitmap")return Response.json({query:{pages:[]}});
        return Response.json({query:{pages:[candidate("invalid-"+q,"All rights reserved"),candidate("shared"),candidate(q.replace(/[^\w]+/g,"-"))]}});
    }
    if(u.host==="upload.wikimedia.org")return new Response(new Uint8Array([255,216,255,0]),{headers:{"content-type":"image/jpeg"}});
    throw new Error("Unmocked network host "+u.hostname);
};
(async()=>{
    const {POST}=require(path.join(root,"src/app/api/generate-itinerary/route.ts"));
    const request=(operation,more={},authorized=true)=>POST(new Request("https://example.test/itinerary",{
        method:"POST",headers:authorized?{authorization:"Bearer isolated"}:{},body:JSON.stringify({
            operation,chunked:true,key:"long-source.txt",draftId:"diagnostic",title:"Portugal em 15 dias",notes:"Telefone: 999888777",...more,
        }),
    }));
    assert.equal((await request("generate",{},false)).status,401);
    assert.deepEqual(urls,[]);
    const progress=[];let value;
    for(let i=0;i<18;i++){
        const response=await request("generate"), data=await response.json();
        if(response.status===202){progress.push(data.progress);clock+=data.progress.retryMs+200;continue}
        assert.equal(response.status,200,data.error);value=data.draft;break;
    }
    assert.ok(value);assert.equal(factsRead,3);
    assert.deepEqual(value.itinerary.days.map(d=>d.date),dates);
    assert.ok(progress.some(p=>p.status==="retry"&&p.completed===3));
    assert.deepEqual(batches.flat(),[...dates.slice(0,6),...dates.slice(3)]);
    assert.equal((await request("save",{draft:value})).status,200);
    assert.equal((await (await request("load")).json()).draft.itinerary.days.length,15);
    const before=batches.length;
    assert.equal((await request("generate")).status,200);assert.equal(batches.length,before);
    const {loadItineraryPhotos}=require(path.join(root,"src/lib/itinerary-images.ts"));
    const pics=await loadItineraryPhotos("Cobertura",["Praça","Ponte by night","", "Teste privado@example.test"]);
    assert.equal(pics.filter(Boolean).length,3);
    assert.equal(new Set(pics.slice(0,3).map(p=>p.source)).size,3);
    assert.ok(photoRequests.includes("Ponte filetype:bitmap"));
    assert.deepEqual(pics.slice(3),[null,null]);
    console.log("PASS: authenticated Groq flow in production mode, 3 extraction parts, 5 day blocks, automatic quota recovery without losing progress, save/reopen, licensed image fallback and no duplicates.");
})().catch(err=>{console.error(err);process.exitCode=1;});
