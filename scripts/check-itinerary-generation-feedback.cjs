const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const {JSDOM} = require("jsdom");
const dom = new JSDOM("<main></main>");
global.window = dom.window;
global.document = dom.window.document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require("react");
const {createRoot} = require("react-dom/client");
const {act} = React;

const {outputText,diagnostics} = ts.transpileModule(readFileSync(path.join(__dirname,"../src/components/itinerary-generation-steps.tsx"),"utf8"),{
    reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
});
assert.deepEqual(diagnostics,[]);
const facts = {partida:"2027-06-15",regresso:"2027-07-01",resumo:"Dados de exemplo",dias_transito:[],alojamentos:[]};
let calls = 0, pending, finish, initial=12, drafts=0;
const checkpoint = savedDays => ({savedDays,cursor:"after-"+savedDays});
const success = count => Response.json({dayProgress:checkpoint(count),...(count===17 && {draft:{itinerary:{days:Array(17).fill({})}}})});
const payloads=[],sequence=[];
const request = async (_client,url,options) => {
    assert.equal(url,"/api/generate-itinerary");
    const {operation} = JSON.parse(options.body);
    assert.equal(JSON.parse(options.body).continuous,true);
    if (operation === "load-facts") return Response.json({facts,dayProgress:checkpoint(initial)});
    assert.equal(operation,"render-draft");
    assert.ok(options.signal);
    payloads.push(JSON.parse(options.body));
    calls++;
    if(sequence.length) return sequence.shift();
    return pending;
};
const client = {};
const guide={};
new Function("exports", ts.transpileModule(readFileSync(path.join(__dirname,"../src/lib/itinerary-guide.ts"),"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText)(guide);
const mocks = {"@/lib/itinerary-guide":guide,sanity:{useClient:()=>client},"@/sanity/studio-fetch":{studioFetch:request}};
const mod = {exports:{}};
new Function("exports","require","module",outputText)(mod.exports,key=>mocks[key]??require(key),mod);
const root = createRoot(document.querySelector("main"));
const button = name => [...document.querySelectorAll("button")].find(b=>b.textContent===name);
const click = name => act(async () => {
    const target=button(name);
    assert.ok(target && !target.matches(":disabled"),name);
    target.click();
});
let jumps=0;
const open = async (id,hasDraft=false,protectedDraft=false) => act(async () => root.render(React.createElement(mod.exports.ItineraryGenerationSteps,{
    key:id,id,title:"Japão de exemplo",notes:"",allowGeneration:true,hasDraft,protectedDraft,onGoToEditor:()=>jumps++,outerBusy:false,
    onDraft:(d,fresh)=>{assert.equal(fresh,true);assert.equal(d.itinerary.days.length,17);drafts++},onFactsDirty:()=>{},onBusy:()=>{},
})));
const bar = () => document.querySelector("progress");
const alert = () => document.querySelector('[role="alert"]');
(async () => {
    await open("existing");
    assert.equal(bar().value,12);
    assert.equal(bar().max,17);
    assert.doesNotMatch(document.body.textContent,/bloco/i);
    const cases = [
        [resolve=>resolve(Response.json({code:"provider_unavailable",error:"O Gemini está temporariamente indisponível."},{status:503})),/O Gemini está temporariamente indisponível\. \(HTTP 503\)/],
        [resolve=>resolve(Response.json({error:"O Gemini não respondeu a tempo."},{status:504})),/O Gemini não respondeu a tempo\. \(HTTP 504\)/],
        [resolve=>resolve(new Response("<html>Gateway Time-out</html>",{status:504})),/O serviço excedeu o tempo de espera \(HTTP 504\)/],
        [resolve=>resolve(Response.json({code:"provider_quota"},{status:429})),/O Gemini atingiu um limite de utilização \(429\)/],
        [resolve=>resolve(new Response("<html>Bad gateway</html>",{status:502})),/HTTP 502/],
        [resolve=>resolve(new Response("<html>Iniciar sessão</html>",{status:200})),/resposta inválida/],
        [(_resolve,reject)=>reject(new TypeError("Failed to fetch")),/Verifica a ligação/],
        [(_resolve,reject)=>reject(new DOMException("timeout","TimeoutError")),/O navegador atingiu o tempo máximo de espera/],
    ];
    for (const [outcome,message] of cases) {
        pending = new Promise((resolve,reject)=>{finish=()=>outcome(resolve,reject);});
        await click("Retomar geração");
        assert.ok(button("A gerar…").matches(":disabled"));
        assert.match(document.body.textContent,/A gerar o dia 13 de 17/);
        assert.equal(payloads.at(-1).continuation,"after-12");
        await act(async () => finish());
        assert.match(alert().textContent,message);
        assert.ok(!button("Retomar geração").matches(":disabled"));
        assert.equal(bar().value,12);
        assert.equal(drafts,0);
    }
    assert.equal(calls,cases.length,"no frontend retries on errors");
    sequence.push(success(13),Response.json({code:"provider_quota"},{status:429}));
    await click("Retomar geração");
    assert.equal(payloads.at(-2).batchDays,1);
    assert.equal(payloads.at(-1).continuation,"after-13");
    assert.equal(bar().value,13);
    assert.match(alert().textContent,/429/);
    assert.equal(calls,cases.length+2);
    // Stop safely even when the editor fields are disabled.
    pending = new Promise(resolve=>{finish=()=>resolve(success(14))});
    await click("Retomar geração");
    await click("Parar geração");
    assert.ok(button("A parar…").matches(":disabled"));
    await act(async()=>finish());
    assert.equal(calls,cases.length+3);
    assert.equal(bar().value,14);
    assert.match(document.body.textContent,/interrompida/);
    assert.equal(drafts,0);
    sequence.push(success(15),success(16),success(17));
    await click("Retomar geração");
    assert.equal(bar().value,17);
    assert.equal(drafts,1);
    assert.ok(button("Abrir roteiro gerado"));
    assert.equal(alert(),null);
    initial=17;
    const beforeJump=calls;
    let prompts=0;
    window.confirm=()=>{prompts++;return false;};
    await open("saved",true);
    assert.ok(!button("Abrir roteiro gerado"));
    await click("Ir para o editor");
    assert.equal(prompts,0);
    await click("Começar nova geração");
    assert.equal(prompts,1);
    await open("protected",true,true);
    await click("Ir para o editor");
    assert.ok(button("Começar nova geração").disabled);
    assert.equal(jumps,2);
    assert.equal(prompts,1);
    assert.equal(calls,beforeJump);
    assert.equal(drafts,1);
    // A single click traverses both six-day boundaries.
    initial=0;
    await open("fresh");
    const start=calls;
    sequence.push(...[3,6,9,12,15,17].map(success));
    await click("Gerar roteiro");
    assert.equal(calls,start+6);
    assert.deepEqual(payloads.slice(start).map(p=>p.continuation),[0,3,6,9,12,15].map(n=>"after-"+n));
    assert.equal(drafts,2);
    assert.equal(bar().value,17);
    window.confirm=()=>true;
    sequence.push(success(3),success(6),Response.json({code:"provider_quota"},{status:429}));
    await click("Começar nova geração");
    assert.deepEqual(payloads.slice(-3).map(p=>p.restart),[true,false,false]);
    assert.equal(bar().value,6);
    assert.equal(drafts,2);
    sequence.push(success(6));
    await click("Retomar geração");
    assert.match(alert().textContent,/progresso mudou/);
    assert.equal(bar().value,6);
    assert.equal(drafts,2);
    await act(async () => root.unmount());
    dom.window.close();
    console.log("OK: erros visíveis junto ao botão, progresso mantido e geração desbloqueada.");
})().catch(error=>{console.error(error);process.exitCode=1;});
