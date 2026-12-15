const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(path, mocks = {}, ambientFetch = fetch) {
    const { outputText } = ts.transpileModule(fs.readFileSync(path, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const moduleShim = { exports: {} };
    new Function("exports", "module", "require", "fetch", outputText)(
        moduleShim.exports, moduleShim, key => mocks[key] ?? require(key), ambientFetch);
    return moduleShim.exports;
}

const operations = [];
let rows = [], commitFails = false, storageResponse;
const {deletePrivateItinerary,translationCodes} = load("src/lib/itinerary-source.ts", {
    "./crm-api": {supabaseAdminConfig:() => ({url:"https://test.invalid",headers:{}})},
    "./studio-request": {},
}, async (url, opts) => {
    assert.equal(url, "https://test.invalid/storage/v1/object/private-itinerary-sources");
    assert.equal(opts.method, "DELETE");
    operations.push(["storage", ...JSON.parse(opts.body).prefixes]);
    return storageResponse ?? Response.json([]);
});
const copies=id=>translationCodes.map(lang=>"translations/"+lang+"/"+id+".json");
const client = { withConfig({token,perspective}) {
    assert.equal(token, "studio-session");
    assert.equal(perspective, "raw");
    return {
        async fetch(query, p) { assert.match(query, /_id in \$ids/); operations.push(["fetch", ...p.ids]); return rows; },
        transaction() { return {
            patch(id, patch) { patch({ifRevisionId(rev) {
                operations.push(["revision", id, rev]); return {unset: () => ({})};
            }}); },
            delete(id) { operations.push(["document", id]); },
            async commit(opts) { assert.equal(opts.visibility,"sync"); if (commitFails) throw Error("changed"); operations.push(["commit"]); },
        }; },
    };
}};
const {POST} = load("src/app/api/itinerary-delete/route.ts", {
    "@/lib/crm-api": {studioBearer:req => req.headers.get("Authorization")},
    "@/lib/studio-request": {
        authorizeTool:async req => req.headers.get("Authorization") ? null : new Response(null,{status:401}),
        studioJson:req => req.json(),
    },
    "@/lib/itinerary-workspace":load("src/lib/itinerary-workspace.ts"),
    "@/lib/itinerary-source":{deletePrivateItinerary},
    "@/sanity/client":{writeClient:client},
});
const tripId = "32b5ec7b-397c-40d0-b4d3-026ed1ff156f";
const request = (body, auth = true) => new Request("https://test.invalid/api/itinerary-delete",{
    method:"POST",headers:auth?{Authorization:"studio-session"}:{},body:JSON.stringify(body),
});
(async () => {
    assert.equal((await POST(request({type:"document",id:"guide",confirmed:true},false))).status,401);
    assert.equal((await POST(request({type:"document",id:"guide"}))).status,400);
    assert.equal((await POST(request({type:"document",id:"crm-"+tripId,confirmed:true}))).status,400);
    assert.equal((await POST(request({type:"trip",id:"not-a-uuid",confirmed:true}))).status,400);
    assert.deepEqual(operations,[]);
    rows=[{_id:"guide",_type:"promotion",_rev:"r"}];
    assert.equal((await POST(request({type:"document",id:"guide",confirmed:true}))).status,409);
    assert.deepEqual(operations.splice(0),[["fetch","guide","drafts.guide"]]);
    rows=[{_id:"guide",_type:"roteiro",_rev:"r"},{_id:"drafts.guide",_type:"roteiro",_rev:"draft-r"}];
    commitFails=true;
    assert.equal((await POST(request({type:"document",id:"guide",confirmed:true}))).status,502);
    assert.ok(!operations.some(entry=>entry[0]==="storage"));
    operations.length=0; commitFails=false;
    assert.equal((await POST(request({type:"document",id:"guide",confirmed:true}))).status,200);
    assert.deepEqual(operations.splice(0), [
        ["fetch","guide","drafts.guide"],["revision","guide","r"],["document","guide"],
        ["revision","drafts.guide","draft-r"],["document","drafts.guide"],["commit"],
        ["storage","reviews/guide.json","drafts/guide.json","facts/guide.json","runs/guide.json",...copies("guide")],
    ]);
    assert.equal((await POST(request({type:"trip",id:tripId,confirmed:true}))).status,200);
    assert.deepEqual(operations.splice(0),[["storage",`reviews/crm-${tripId}.json`,`drafts/crm-${tripId}.json`,`facts/crm-${tripId}.json`,`runs/crm-${tripId}.json`,...copies("crm-"+tripId)]]);
    storageResponse=Response.json({code:"NoSuchBucket"},{status:404});
    rows=[];
    assert.equal((await POST(request({type:"document",id:"empty",confirmed:true}))).status,200);
    assert.deepEqual(operations.splice(0),[["fetch","empty","drafts.empty"],["storage","reviews/empty.json","drafts/empty.json","facts/empty.json","runs/empty.json",...copies("empty")]]);
    storageResponse=Response.json({code:"ServerError"},{status:502});
    rows=[{_id:"drafts.guide",_type:"roteiro",_rev:"draft-r"}];
    const failure=await POST(request({type:"document",id:"guide",confirmed:true}));
    assert.equal(failure.status,502);
    assert.match((await failure.json()).error,/Tenta novamente sem sair do editor/);
    console.log("Delete itinerary: confirmation, exact type and scope, revisions, independent/CRM targets, and retry passed.");
})().catch(error=>{console.error(error);process.exitCode=1;});
