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
const facts = {partida:"2027-06-15",regresso:"2027-07-02",resumo:"Dados de exemplo",dias_transito:[],alojamentos:[]};
let calls = 0, pending, finish;
const payloads=[],sequence=[];
const request = async (_client,url,options) => {
    assert.equal(url,"/api/generate-itinerary");
    const {operation} = JSON.parse(options.body);
    if (operation === "load-facts") return Response.json({facts,progress:{done:1,total:3}});
    assert.equal(operation,"render-draft");
    assert.ok(options.signal);
    payloads.push(JSON.parse(options.body));
    calls++;
    if(sequence.length) return sequence.shift();
    return pending;
};
const client = {};
const mocks = {sanity:{useClient:()=>client},"@/sanity/studio-fetch":{studioFetch:request}};
const mod = {exports:{}};
new Function("exports","require","module",outputText)(mod.exports,key=>mocks[key]??require(key),mod);
const root = createRoot(document.querySelector("main"));
const button = () => [...document.querySelectorAll("button")].find(b=>/Gerar bloco seguinte|A gerar…/.test(b.textContent));

(async () => {
    await act(async () => root.render(React.createElement(mod.exports.ItineraryGenerationSteps,{
        id:"test",title:"Japão de exemplo",notes:"",allowGeneration:true,hasDraft:false,outerBusy:false,
        onDraft:()=>assert.fail("não deve substituir o rascunho"),onFactsDirty:()=>{},onBusy:()=>{},
    })));
    const cases = [
        [resolve=>resolve(Response.json({code:"provider_unavailable",error:"O Gemini está temporariamente indisponível."},{status:503})),/Bloco 2 de 3: O Gemini está temporariamente indisponível\. \(HTTP 503\)/],
        [resolve=>resolve(Response.json({error:"O Gemini não respondeu a tempo."},{status:504})),/Bloco 2 de 3: O Gemini não respondeu a tempo\. \(HTTP 504\)/],
        [resolve=>resolve(new Response("<html>Gateway Time-out</html>",{status:504})),/Bloco 2 de 3: O serviço excedeu o tempo de espera \(HTTP 504\)/],
        [resolve=>resolve(Response.json({code:"provider_quota"},{status:429})),/Bloco 2 de 3: O modelo atingiu um limite \(429\)/],
        [resolve=>resolve(new Response("<html>Bad gateway</html>",{status:502})),/HTTP 502/],
        [resolve=>resolve(new Response("<html>Iniciar sessão</html>",{status:200})),/resposta inválida/],
        [(_resolve,reject)=>reject(new TypeError("Failed to fetch")),/Verifica a ligação/],
        [(_resolve,reject)=>reject(new DOMException("timeout","TimeoutError")),/O navegador atingiu o tempo máximo de espera/],
    ];
    for (const [outcome,message] of cases) {
        pending = new Promise((resolve,reject)=>{finish=()=>outcome(resolve,reject);});
        assert.equal(button().textContent,"Gerar bloco seguinte");
        await act(async () => button().click());
        assert.ok(button().matches(":disabled"));
        assert.ok([...button().parentElement.querySelectorAll('[role="status"]')].some(element=>/A gerar o bloco 2 de 3/.test(element.textContent)));
        await act(async () => finish());
        const alert = button().parentElement.querySelector('[role="alert"]');
        assert.ok(alert,"erro junto ao botão");
        assert.match(alert.textContent,message);
        assert.equal(button().matches(":disabled"),false);
        assert.match(button().parentElement.textContent,/1\/3 guardados/);
    }
    assert.equal(calls,cases.length,"não existe nova tentativa automática");
    sequence.push(Response.json({progress:{done:1,total:3,partialDays:1},continuation:"next-day"}),
                  Response.json({code:"plan_timeout",error:"O Gemini não respondeu a tempo."},{status:504}));
    await act(async()=>button().click());
    assert.equal(payloads.at(-2).batchDays,1);
    assert.equal(payloads.at(-1).continuation,"next-day");
    const resume=[...document.querySelectorAll("button")].find(b=>b.textContent==="Retomar bloco");
    assert.ok(resume && !resume.matches(":disabled"));
    assert.match(resume.parentElement.textContent,/7 de 18 dias guardados/);
    const previous=calls;
    sequence.push(Response.json({progress:{done:1,total:3,partialDays:2},continuation:"next"}),
                  Response.json({progress:{done:2,total:3}}));
    await act(async()=>resume.click());
    assert.equal(calls,previous+2);
    assert.match(button().parentElement.textContent,/2\/3 guardados/);
    assert.equal(button().textContent,"Gerar bloco seguinte");
    assert.equal(button().parentElement.querySelector('[role="alert"]'),null);
    await act(async () => root.unmount());
    dom.window.close();
    console.log("OK: erros visíveis junto ao botão, progresso mantido e geração desbloqueada.");
})().catch(error=>{console.error(error);process.exitCode=1;});
