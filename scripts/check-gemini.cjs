const assert=require("node:assert/strict");
const ts=require("typescript");
const source=ts.transpileModule(require("node:fs").readFileSync("src/lib/gemini.ts","utf8"),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
let now=Date.parse("2026-12-15T12:00Z");
function manager(){
 const calls=[],errors=[],api={};
 class Client{
   constructor(options){assert.equal(options.httpOptions.retryOptions.attempts,1);}
   models={generateContent:async({model,config})=>{
     if(model==="gemini-helium")assert.equal(config.thinkingConfig.thinkingLevel,"low");
     assert.equal(config.tools,undefined);
     calls.push(model);
     if(errors.length)throw errors.shift();
     return {text:'{"ok":true}'};
   }};
 }
 new Function("exports","require","process","Date",source)(api,key=>key==="@google/genai"?{GoogleGenAI:Client,ThinkingLevel:{LOW:"low"}}:require(key),
   {env:{GEMINI_API_KEY:"fixture"}},class extends Date{static now(){return now;}});
 return {...api,calls,errors};
}
const fail=(status,text="offline")=>Object.assign(new Error(text),{status});
const opts={maxTokens:100,json:true};
(async()=>{
 const a=manager();
 assert.equal(a.calls.length,0);
 assert.equal(a.aiStatus().models.length,6);
 await assert.rejects(a.generateText("unknown",{...opts,model:"unlisted"}));
 assert.equal(a.calls.length,0);
 a.errors.push(fail(429,"requestsPerDay"),fail(404));
 await Promise.all([a.generateText("x",opts),a.generateText("x",opts)]);
 assert.deepEqual(a.calls,["gemini-3.5-flash-lite","gemini-3.1-flash-lite","gemini-3.6-flash"]);
 assert.equal(a.aiStatus().models[0].retryAt,Date.parse("2026-12-16T08:00Z"));
 assert.equal(a.modelsFor("light")[0],"gemini-3.6-flash");
 a.errors.push(fail(403));await assert.rejects(a.generateText("x",opts),{status:403});
 assert.equal(a.calls.length,4);
 const h=manager();
 for(const task of ["outline","excursion","writing","quality"])assert.equal(h.modelsFor(task)[0],"gemini-helium");
 assert.ok(!h.modelsFor("light").includes("gemini-helium"));
 h.errors.push(fail(429));
 await h.generateText("document",{...opts,task:"extraction"});
 assert.deepEqual(h.calls,["gemini-3.5-flash-lite","gemini-helium"]);
 h.errors.push(fail(404));
 await h.generateText("walk",{...opts,task:"excursion"});
 assert.deepEqual(h.calls.slice(2),["gemini-helium","gemini-3.8-flash"]);
 assert.equal(h.modelsFor("outline")[0],"gemini-4-hydrogen");
 await assert.rejects(h.generateText("check",{...opts,task:"quality"}),{status:503});
 assert.equal(h.calls.length,4);
 const q=manager();
 q.errors.push(fail(429,"requestsPerDay"));
 await assert.rejects(q.generateText("check",{...opts,task:"quality"}),{status:429,daily:true});
 assert.deepEqual(q.calls,["gemini-helium"]);
 assert.equal(q.modelsFor("writing")[0],"gemini-3.8-flash");
 for(const days of [15,18,24]){
   const local=manager();
   for(let block=0;block<days/3;block++) await local.generateText("day"+block,{...opts,task:"writing"});
   assert.throws(()=>local.modelsFor("quality"),{status:429,daily:false,retryAt:now+60000});
   now+=61000;
   assert.equal(local.modelsFor("quality")[0],"gemini-helium");
 }
 const b=manager();
 for(let i=0;i<6;i++)await b.generateText("p"+i,{...opts,task:"writing"});
 assert.equal(b.calls[5],"gemini-3.8-flash");
 now+=61000;
 assert.equal(b.modelsFor("writing")[0],"gemini-helium");
 const c=manager();
 for(let i=0;i<5;i++)c.errors.push(fail(429,"retry in 70s"));
 await assert.rejects(c.generateText("test",opts),{status:429,retryAt:now+70000});
 await assert.rejects(c.generateText("test2",opts),{status:429});
 assert.equal(c.calls.length,5);
 now+=71000;
 for(let i=0;i<2;i++)await c.generateText("translation",{...opts,cacheTranslation:true});
 assert.equal(c.calls.length,6);
 now=Date.parse("2027-05-07T12:00Z");
 assert.ok(!c.modelsFor("light").includes("gemini-3.1-flash-lite"));
 console.log("PASS model policy, duplicate suppression, cooldowns, expiry, no retry on auth, translation cache");
})().catch(e=>{console.error(e);process.exitCode=1;});
