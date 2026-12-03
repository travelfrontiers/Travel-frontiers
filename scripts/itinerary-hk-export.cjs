const fs=require("node:fs"),path=require("node:path"),Module=require("node:module"),crypto=require("node:crypto"),zlib=require("node:zlib");
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="dot-itinerary-groq-admin")process.exit(0);
const input=process.env.GROQ_SAMPLE_ITINERARY;
if(!input||!process.env.GROQ_API_KEY){console.log("hk_groq_result",JSON.stringify({ok:false,code:"missing-preview-settings"}));process.exit(0)}
const ts=require("typescript"), spec=JSON.parse(input), root=path.resolve(__dirname,"..");
const facts=spec.facts;
const source=[facts.resumo,"Datas: "+facts.partida+" a "+facts.regresso,
    "Alojamentos indicados no roteiro, sem confirmação de reserva: "+JSON.stringify(facts.alojamentos),
    "Dias de trânsito: "+facts.dias_transito.join(", "),
    "Programa por data:",...facts.visitas_previstas.map(x=>x.data+": "+x.paragens)].join("\n");
require.extensions[".ts"]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
}).outputText,f);
const original=Module._load, rows=new Map();
Module._load=function(id,parent,main){
    if(id==="@/lib/studio-request")return {authorizeTool:async()=>null,studioJson:r=>r.json()};
    if(id==="@/lib/itinerary-source")return {
        loadPrivateSource:async()=>Buffer.from(source),sourceExtension:()=>"txt",
        privateItineraryDraft:async(id,value)=>value?rows.set("d-"+id,value):rows.has("d-"+id)?JSON.parse(rows.get("d-"+id)):null,
        privateItineraryProgress:async(id,value)=>value?rows.set("p-"+id,value):rows.has("p-"+id)?JSON.parse(rows.get("p-"+id)):null,
    };
    if(id==="@/lib/itinerary-images")return {loadItineraryPhotos:async(cover,days)=>Array(days.length+1).fill(null)};
    if(id.startsWith("@/"))id=path.join(root,"src",id.slice(2));
    return original.call(this,id,parent,main);
};
function seal(draft){
    const key=crypto.randomBytes(32),nonce=crypto.randomBytes(12);
    const cipher=crypto.createCipheriv("aes-256-gcm",key,nonce);
    const bytes=Buffer.concat([cipher.update(zlib.gzipSync(Buffer.from(JSON.stringify(draft)))),cipher.final()]);
    const encKey=crypto.publicEncrypt({key:fs.readFileSync(path.join(__dirname,"itinerary-hk-recipient.pem")),oaepHash:"sha256"},key);
    const sealed=JSON.stringify({key:encKey.toString("base64"),nonce:nonce.toString("base64"),
        tag:cipher.getAuthTag().toString("base64"),data:bytes.toString("base64")});
    const chunks=Buffer.from(sealed).toString("base64").match(/.{1,850}/g);
    chunks.forEach((value,i)=>console.log("hk_groq_capsule",i,chunks.length,value));
}
(async()=>{
    const {POST}=require(path.join(root,"src/app/api/generate-itinerary/route.ts"));
    const request=(operation,more={})=>POST(new Request("https://example.test/itinerary",{
        method:"POST",body:JSON.stringify({operation,chunked:true,key:"redacted.txt",draftId:"hk-tour-preview",title:spec.title,notes:spec.notes,...more}),
    }));
    const start=Date.now(); let generated;
    for(let i=0;i<20 && Date.now()-start<325000;i++){
        const res=await request("generate"), data=await res.json();
        if(res.status===202){
            const {completed,total,retryMs,status}=data.progress;
            console.log("hk_groq_progress",JSON.stringify({completed,total,retryMs,status}));
            await new Promise(resolve=>setTimeout(resolve,retryMs+50)); continue;
        }
        if(!res.ok){console.log("hk_groq_result",JSON.stringify({ok:false,code:"generator",status:res.status}));return;}
        generated=data.draft;break;
    }
    const dates=facts.visitas_previstas.map(x=>x.data);
    if(!generated||JSON.stringify(generated.itinerary.days.map(d=>d.date))!==JSON.stringify(dates)){
        console.log("hk_groq_result",JSON.stringify({ok:false,code:"date-validation"}));return;
    }
    const saved=await request("save",{draft:generated});
    if(saved.status!==200){console.log("hk_groq_result",JSON.stringify({ok:false,code:"save",status:saved.status}));return;}
    const stored=(await (await request("load")).json()).draft;
    seal(stored);
    console.log("hk_groq_result",JSON.stringify({ok:true,days:stored.itinerary.days.length,elapsedMs:Date.now()-start}));
})().catch(err=>console.log("hk_groq_result",JSON.stringify({ok:false,code:"local",errorName:err instanceof Error?err.name:"unknown"})));
