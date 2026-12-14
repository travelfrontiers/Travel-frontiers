if(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='codex/itinerary-availability-20261214'){
const {GoogleGenAI}=require('@google/genai');
const client=new GoogleGenAI({apiKey:process.env.GEMINI_API_KEY,httpOptions:{timeout:12000}});
function reason(e) {
 const kinds = ['overloaded','high demand','unavailable','not found','capacity','deadline','try again','quota','busy','timeout','service disabled','upstream','model is','temporarily','internal error','fetch failed','access denied','region','restricted','unsupported','API key','permission','proxy','connection','gateway','maintenance'];
 return [e.status,kinds.filter(k=>String(e.message).toLowerCase().includes(k.toLowerCase())).join(',')].join(' ');
}
(async()=>{
 let available=[];
 try{
 const models=await client.models.list({config:{pageSize:100}});
 for (const m of models.page) if(/^models\/gemini-[0-9.]+-(?:flash|pro|hydrogen|neon)(?:-lite)?$/.test(m.name)&&m.supportedActions?.includes('generateContent'))available.push(m.name.slice(7));
 console.log('ROUTE_QA models',available.join(' '));
 }catch(e){console.log('ROUTE_QA list',reason(e))}
 const selected=['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-4-hydrogen',...available.filter(x=>x.includes('flash')&&!x.includes('lite')).slice(0,2)];
 for(const model of selected){
 try{const r=await client.models.generateContent({model,contents:'Return only the word OK.',config:{maxOutputTokens:64}}); console.log('ROUTE_QA',model,'success',Boolean(r.text));}
 catch(e){console.log('ROUTE_QA',model,reason(e))}
 }
})().catch(()=>console.log('ROUTE_QA unavailable'));
}
