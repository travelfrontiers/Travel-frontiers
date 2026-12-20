import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { createHash } from "node:crypto";

// Explicit project free-tier allowlist. Never discover and enable a new model automatically.
const lite="gemini-3.5-flash-lite", legacy="gemini-3.1-flash-lite";
const flash="gemini-3.8-flash", backup="gemini-3.6-flash", hydrogen="gemini-4-hydrogen";
const helium="gemini-helium";
// Local per-instance ceilings, not a reading of the project's remaining quota.
const limits:Record<string,[number,number]>={
    [lite]:[15,500],[legacy]:[15,500],[flash]:[5,20],[backup]:[5,20],[hydrogen]:[5,20],[helium]:[5,20]
};
const policy={
    outline:[helium,hydrogen,flash,backup,lite,legacy],
    writing:[helium,flash,backup,lite,legacy,hydrogen],
    excursion:[helium,flash,backup,lite,legacy,hydrogen],
    extraction:[lite,helium,legacy,backup,flash,hydrogen],
    quality:[helium],
    light:[lite,legacy,backup,flash,hydrogen],
};
type Task=keyof typeof policy;
type Options={cacheTranslation?:boolean;json?:boolean;maxTokens:number;timeoutMs?:number;schema?:Record<string,unknown>;task?:Task;model?:string};
type Meter={minute:number[];day:number;reset:number;until:number;reason:string;last?:number};
const meters=new Map<string,Meter>();
const pending=new Map<string,Promise<string>>();
const translations=new Map<string,{text:string;expires:number}>();
const pacific=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hourCycle:"h23",hour:"2-digit",minute:"2-digit",second:"2-digit"});
function midnight(now:number){
    const [h,m,s]=pacific.format(now).split(":").map(Number);
    const guess=now+(86400-h*3600-m*60-s)*1000;
    const hour=Number(pacific.format(guess).split(":")[0]);
    return guess+(hour===23?1:-hour)*3600000;
}
function meter(model:string,now=Date.now()){
    let state=meters.get(model);
    if(!state){
        state={minute:[],day:0,reset:midnight(now),until:0,reason:""};
        meters.set(model,state);
    }
    if(now>=state.reset){state.day=0;state.reset=midnight(now);}
    state.minute=state.minute.filter(t=>now-t<60_000);
    if(model===legacy&&now>=Date.UTC(2027,4,7)){
        state.until=Number.MAX_SAFE_INTEGER;
        state.reason="Descontinuado";
        return state;
    }
    const [rpm,rpd]=limits[model];
    if(state.day>=rpd&&state.reset>state.until){state.until=state.reset;state.reason="Limite diário";}
    if(state.minute.length>=rpm&&state.minute[0]+60_000>state.until){
        state.until=state.minute[0]+60_000;state.reason="Limite por minuto";
    }
    return state;
}
export function aiStatus(){
    const now=Date.now();
    return {configured:Boolean(process.env.GEMINI_API_KEY),models:Object.entries(limits).map(([name,[rpm,rpd]])=>{
        const m=meter(name,now);
        return {name,rpm,rpd,minute:m.minute.length,day:m.day,last:m.last,
            reason:m.until>now?m.reason:"",retryAt:m.until>now&&m.until<Number.MAX_SAFE_INTEGER?m.until:null};
    })};
}
function paused(pool:string[]){
    const states=pool.map(k=>meter(k));
    const retryAt=Math.min(...states.map(s=>s.until));
    const status=states.some(s=>s.reason.startsWith("Limite"))?429:503;
    return Object.assign(new Error("Modelos em pausa."),{status,retryAt,daily:states.every(s=>s.reason==="Limite diário")});
}
export function modelsFor(task:Task){
    const available=policy[task].filter(name=>meter(name).until<=Date.now());
    if(!available.length)throw paused(policy[task]);
    return available;
}
function failure(model:string,error:unknown){
    const m=meter(model),now=Date.now();
    const status=Number((error as {status?:number})?.status);
    const msg=error instanceof Error?error.message:"";
    let until=0,reason="";
    if(status===429){
        const daily=/per[ _-]?day|daily|requestsperday|\brpd\b/i.test(msg);
        const delay=Number(/(?:retryDelay[" :]+|retry in )(\d+(?:\.\d+)?)s/i.exec(msg)?.[1]??0);
        until=daily?m.reset:now+Math.max(60_000,Math.ceil(delay*1000));
        reason=daily?"Limite diário":"Limite temporário";
    }else if(status===404||status===410||status===400&&/model.*(?:not supported|not found|deprecated)/i.test(msg)){
        until=now+86400_000;reason="Modelo indisponível";
    }else if([408,500,502,503,504].includes(status)||error instanceof Error&&["TimeoutError","AbortError"].includes(error.name)){
        until=now+30_000;reason="Falha temporária";
    }
    if(until>m.until){m.until=until;m.reason=reason;}
    if(until)return true;
    return !status&&(error instanceof SyntaxError||error instanceof RangeError||error instanceof TypeError||msg==="Resposta Gemini vazia.");
}
async function request(prompt:string,o:Options){
    const apiKey=process.env.GEMINI_API_KEY;
    if(!apiKey)throw new Error("Gemini indisponível.");
    if(o.model!==undefined&&!Object.hasOwn(limits,o.model))throw new Error("Modelo fora da lista autorizada.");
    // Explicit model means the itinerary validator owns the retry loop and deadline.
    const pool=o.model?[o.model]:modelsFor(o.task??"light");
    const budget=o.timeoutMs??20_000,deadline=Date.now()+budget;
    let last:unknown;
    for(const [i,model] of pool.entries()){
        const state=meter(model),now=Date.now();
        if(state.until>now)continue;
        if(deadline-now<1000)break;
        const timeout=Math.min(deadline-now,o.model||i?budget:Math.round(budget*0.72));
        const client=new GoogleGenAI({apiKey,httpOptions:{timeout,retryOptions:{attempts:1}}});
        state.day++;state.minute.push(now);
        try{
            const response=await client.models.generateContent({model,contents:prompt,config:{
                maxOutputTokens:o.maxTokens,
                ...(model===hydrogen||model===helium?{thinkingConfig:{thinkingLevel:ThinkingLevel.LOW}}:{}),
                ...(o.json||o.schema?{responseMimeType:"application/json"}:{}),
                ...(o.schema?{responseJsonSchema:o.schema}:{})
            }});
            if(response.candidates?.[0]?.finishReason==="MAX_TOKENS")throw new RangeError("A resposta atingiu o limite de texto.");
            if(response.promptFeedback?.blockReason||["SAFETY","PROHIBITED_CONTENT","RECITATION"].includes(response.candidates?.[0]?.finishReason??""))
                throw new Error("Resposta bloqueada.");
            const value=response.text?.trim();
            if(!value)throw new Error("Resposta Gemini vazia.");
            if(o.json||o.schema)JSON.parse(value);
            state.last=Date.now();
            console.info("gemini_success",{model,task:o.task??"light",attempt:i+1});
            return value;
        }catch(error){
            last=error;
            if(!failure(model,error))throw error;
            console.warn("gemini_retryable",{model,status:Number((error as {status?:number})?.status)||0});
        }
    }
    if(!o.model&&pool.every(k=>meter(k).until>Date.now()))throw paused(policy[o.task??"light"]);
    throw last??Object.assign(new Error("Modelo em pausa."),{status:503});
}

export async function generateText(prompt:string,options:Options){
    const key=createHash("sha256").update(JSON.stringify([options,prompt])).digest("hex");
    const existing=pending.get(key);
    if(existing)return existing;
    const cached=translations.get(key);
    if(cached&&cached.expires>Date.now())return cached.text;
    const work=request(prompt,options);
    pending.set(key,work);
    try{
        const text=await work;
        // Only promotion translations are retained. Never cache client drafts or document text.
        if(options.cacheTranslation&&options.json&&!options.schema&&text.length<32000){
            if(translations.size>=32)translations.delete(translations.keys().next().value!);
            translations.set(key,{text,expires:Date.now()+300_000});
        }
        return text;
    }finally{pending.delete(key);}
}
