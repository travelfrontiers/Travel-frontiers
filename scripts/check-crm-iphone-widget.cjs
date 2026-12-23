const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const fixed = "2027-07-14T23:15:00Z"; // 15 July in Lisbon.
class Clock extends Date { constructor(...args) { super(...(args.length ? args : [fixed])); } }
const key = "a".repeat(64), env = {};
let calls = [], upstreamFailure = false, studioAuthorized = false;
const f = (id, due, departure, status = null) => ({
  id, due_at: due, source_service_id: id,
  crm_trips: { id: "ignored", status: "confirmed", archived_at: null },
  crm_trip_services: { id, service_type: "flight", starts_on: departure.slice(0, 10), ends_on: null, departure_at: departure, booking_status: status },
});
const tasks = [
  f("open", "2027-07-14T22:00:00Z", "2027-07-16T05:00:00Z"),
  f("later", "2027-07-15T08:30:00Z", "2027-07-16T14:00:00Z"),
  f("departed", "2027-07-13T04:00:00Z", "2027-07-14T21:00:00Z"),
  f("cancelled", "2027-07-15T08:00:00Z", "2027-07-16T11:00:00Z", "cancelled"),
  f("outside", "2027-07-30T08:00:00Z", "2027-08-01T10:00:00Z"),
];
const trip = (id, status = "confirmed", archived_at = null, departure_date = null, return_date = null) => ({id,status,archived_at,departure_date,return_date});
const trips = [trip("active","confirmed",null,"2027-07-18","2027-07-31"), trip("completed","completed",null,"2027-07-18"), trip("cancelled","cancelled"), trip("archived","confirmed","2027-07-14")];
const task = (id, trip_id, due_at, extra = {}) => ({id,trip_id,due_at,completed:false,source_service_id:null,...extra});
const manualTasks = [task("today","active","2027-07-14T23:30:00Z"),task("past","completed","2027-07-13T10:00:00Z"),task("future","active","2027-07-20T10:00:00Z"),task("done","active","2027-07-20T10:00:00Z",{completed:true}),task("generated","active","2027-07-20T10:00:00Z",{source_service_id:"flight"}),task("cancelled","cancelled","2027-07-20T10:00:00Z"),task("archived","archived","2027-07-20T10:00:00Z"),task("outside","active","2027-08-03T10:00:00Z"),task("undated","active",null)];
const service = (id, starts_on, booking_status, trip_id="active", ends_on=starts_on) => ({id,trip_id,service_type:"accommodation",starts_on,ends_on,booking_status,departure_at:null});
const services = [service("hotel","2027-07-18","pending"),service("confirmed","2027-07-18","confirmed"),service("cancelled","2027-07-18","cancelled"),service("past","2027-07-01","pending"),service("undated",null,"pending"),service("archive","2027-07-18","pending","archived"),service("completed","2027-07-18","pending","completed")];
const fakeFetch = async (url, init) => {
  calls.push({url: new URL(url), init});
  const u = new URL(url);
  const data = url.includes("crm_payment_deadlines")
    ? [{due_on:"2027-07-14"}, {due_on:"2027-07-15"}, {due_on:"2027-07-21"}]
    : u.pathname.endsWith("/crm_trips") ? trips : u.pathname.endsWith("/crm_trip_services") ? services
    : u.searchParams.get("source_service_id") === "is.null" ? manualTasks : tasks;
  return { ok: !upstreamFailure, headers: new Headers({"Content-Range": `0-${data.length-1}/${data.length}`}), json: async () => data };
};
function load(file) {
  const full = path.join(root, file);
  const source = ts.transpileModule(fs.readFileSync(full, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = {exports:{}};
  const resolve = name => name === "next/server" ? {NextResponse: {json: (body, options) => Response.json(body, options)}} :
    name === "@/lib/crm-api" ? {isAuthorizedStudioUser: async () => studioAuthorized, supabaseAdminConfig: () => ({url:"https://stub.invalid",headers:{apikey:"fake"}})} :
    name.startsWith("@/") ? load("src/" + name.slice(2) + ".ts") :
    name.startsWith("./") ? load(path.join(path.dirname(file), name + ".ts")) : require(name);
  new Function("require","module","exports","Date","process","fetch",source)(resolve,mod,mod.exports,Clock,{env},fakeFetch);
  return mod.exports;
}
async function main() {
  const {GET, POST} = load("src/app/api/crm/iphone-widget/route.ts");
  const request = (token, suffix = "") => new Request("https://stub.invalid/api/crm/iphone-widget" + suffix,
    {headers:token ? {Authorization:"Bearer " + token} : {}});
  assert.equal((await POST(request(null))).status, 401);
  studioAuthorized = true;
  assert.equal((await POST(request("studio"))).status, 503);
  assert.equal((await GET(request(key))).status, 401);
  env.CRM_IPHONE_WIDGET_TOKEN = key;
  assert.equal((await POST(request(key))).status, 401);
  const pairing = await POST(request("studio"));
  assert.equal(pairing.status, 200);
  assert.equal(pairing.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await pairing.json(), { token: key });
  studioAuthorized = false;
  assert.equal((await POST(request("studio"))).status, 401);
  for (const q of [request(null, "?token=" + key), request("b".repeat(64)), request("a".repeat(63))]) {
    assert.equal((await GET(q)).status, 401);
  }
  assert.equal(calls.length, 0);
  const response = await GET(request(key));
  const summary = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(summary, {version:1, updatedAt:"2027-07-14T23:15:00.000Z",
    payments:{pending:2,overdue:1,next:"2027-07-15"}, actions:{pending:6,urgent:2,next:"2027-07-13",nextKind:"Tarefa"}, checkins:{pending:2,open:1,next:"2027-07-14T22:00:00Z"}});
  assert.equal(calls[0].url.searchParams.get("due_on"), "lte.2027-07-22");
  assert.equal(calls[1].url.searchParams.get("completed"), "eq.false");
  assert.equal(calls[1].url.searchParams.get("crm_trips.archived_at"), "is.null");
  for (const call of calls) {
    assert.equal(call.init.method, undefined); // Fetch default GET.
    assert.equal(call.init.cache, "no-store");
    assert.doesNotMatch(call.url.searchParams.get("select"), /title|address|email|pnr|name|amount|reference/);
  }
  upstreamFailure = true;
  assert.equal((await GET(request(key))).status, 502);
  const js = fs.readFileSync(path.join(root,"integrations/iphone/CRM-Travel-Frontiers.js"),"utf8");
  async function simulate({configured, demo, fail}) {
    const labels = [];
    let tapped;
    class Stack {
      addStack() { return new Stack(); } addText(value) { labels.push(value); return {}; }
      addSpacer() {} layoutVertically() {} setPadding() {}
    }
    class Api {
      constructor(url) { assert.match(url, /^https:\/\/promo\.travelfrontiers\.pt\/api\/crm\/iphone-widget$/); }
      async loadJSON() {
        assert.equal(this.headers.Authorization, "Bearer " + key);
        assert.equal(this.onRedirect(), null);
        this.response = {statusCode:fail ? 502 : 200};
        return fail ? {error:"hidden"} : summary;
      }
    }
    await vm.runInNewContext(`(async()=>{${js}})()`, {
      config:{runsInWidget:true}, args:{widgetParameter:demo ? "demo" : null},
      Keychain:{contains:()=>configured,get:()=>key}, Request:Api,
      ListWidget:Stack, Color:class {}, Font:{boldSystemFont:()=>"",systemFont:()=>""},
      Script:{setWidget:w=>{tapped=w.url;},complete(){}},
    });
    assert.equal(tapped, "https://promo.travelfrontiers.pt/admin/crm");
    return labels.join("|");
  }
  assert.match(await simulate({configured:false, demo:true}), /DADOS FICTÍCIOS/);
  assert.match(await simulate({configured:false}), /Ligação por configurar/);
  assert.match(await simulate({configured:true, fail:true}), /Não foi possível atualizar/);
  assert.match(await simulate({configured:true}), /1 em atraso.*1 aberto.*Ações · 14d.*6.*2 urgentes.*Tarefa: 13\/07.*15\/07 · 00:15/);
  console.log("OK: autorização, leitura sem escrita, Lisboa, dados mínimos, erro e widget em simulação.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
