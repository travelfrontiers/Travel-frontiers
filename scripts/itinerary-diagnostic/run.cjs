const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "dot-itinerary-diagnostic") {
    console.log("itinerary_probe skipped: not the isolated preview");
    process.exit(0);
}
if (!process.env.GEMINI_API_KEY) {
    console.log("itinerary_probe blocked: no preview Gemini credential");
    process.exit(0);
}

const root = path.resolve(__dirname, "../..");
const routeFile = path.join(root, "src/app/api/generate-itinerary/route.ts");
const transpile = (source) => ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;
require.extensions[".ts"] = (mod, file) => mod._compile(transpile(fs.readFileSync(file, "utf8")), file);

const actualGenerate = require(path.join(root, "src/lib/gemini.ts")).generateText;
const originalLoad = Module._load;
const facts = JSON.stringify({
    partida:"2027-04-10", regresso:"2027-04-11", resumo:"Porto, dois dias. Sem reservas confirmadas.",
    dias_transito:[], alojamentos:[], visitas_previstas:[],
});
let mode, count, result;
Module._load = function (id, parent, main) {
    if (id === "@/lib/studio-request") return { authorizeTool: async () => null, studioJson: (r) => r.json() };
    if (id === "@/lib/itinerary-source") return {
        loadPrivateSource: async () => Buffer.from("Fim de semana fictício no Porto, 10 a 11 de abril de 2027, sem reservas."),
        sourceExtension: () => "txt",
    };
    if (id === "@/lib/gemini") return { generateText: async (prompt, options) => {
        if (count++ === 0) return facts;
        if (count > 2) throw new Error("Bounded probe: one real attempt per variant");
        const model = mode === "legacy" ? "gemini-3.1-flash-lite" : "gemini-3.5-flash-lite";
        const started = Date.now();
        try {
            const answer = await actualGenerate(prompt, {
                ...options, model, thinkingLevel: undefined,
                maxTokens: Math.min(options.maxTokens, 4096), timeoutMs: 35_000,
            });
            result = { model, provider:"ok", elapsedMs: Date.now()-started };
            return answer;
        } catch(error) {
            result = { model, provider:Number.isInteger(error?.status) ? error.status : "local-error",
                errorName:error instanceof Error ? error.name : "unknown", elapsedMs:Date.now()-started };
            // Prevent the route's internal automatic retries in this two-call comparison.
            throw new Error("Gemini diagnostic attempt ended");
        }
    }};
    if (/^@\/lib\/itinerary-(images|pdf|word)$/.test(id)) return {};
    if(id.startsWith("@/")) id = path.join(root, "src", id.slice(2));
    return originalLoad.call(this,id,parent,main);
};
function loadRoute(source) {
    const m = new Module(routeFile, module);
    m.filename = routeFile;
    m.paths = Module._nodeModulePaths(path.dirname(routeFile));
    m._compile(transpile(source), routeFile);
    return m.exports.POST;
}

(async () => {
    for (mode of ["legacy", "current"]) {
        count=0; result=null;
        const source = fs.readFileSync(mode==="legacy" ? path.join(__dirname,"legacy-route.txt") : routeFile, "utf8");
        const post = loadRoute(source);
        const response = await post(new Request("https://example.test/itinerary", {
            method:"POST", body:JSON.stringify({operation:"generate", key:"synthetic.txt", title:"Fim de semana fictício no Porto"}),
        }));
        const json = await response.json();
        console.log("itinerary_probe", JSON.stringify({mode,...result,routeStatus:response.status,days:json.draft?.itinerary?.days?.length??0}));
    }
})().catch(err => { console.log("itinerary_probe local failure", err instanceof Error ? err.name : "unknown"); process.exitCode = 1; });
