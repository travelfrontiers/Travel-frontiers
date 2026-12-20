const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const mocks = {};
const nativeLoad = Module._load;
Module._load = function(specifier, ...args) {
  if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
  if (specifier.startsWith("@/")) specifier = path.join(__dirname, "../src", specifier.slice(2));
  return nativeLoad.call(this, specifier, ...args);
};
for (const extension of [".ts", ".tsx"]) {
  require.extensions[extension] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  }).outputText, filename);
}
const { businessMonths, businessRange, confirmationDates, summarizeBusiness } = require("../src/lib/crm-business");
const Overview = require("../src/components/crm-business-overview").default;
const trip = (trip_id, fields = {}) => ({ trip_id, status: "confirmed", currency: "EUR", archived_at: null,
  total_amount: 1200, payable_total: 1100, commission_confirmed: null, commission_expected: 100, commission_net: 10, ...fields });

test("reads real confirmation rather than departure, creation while planning or later status updates", () => {
  const events = [
    {trip_id:"a",created_at:"2026-10-12T10:00:00Z",status:"planning",previous:null},
    {trip_id:"a",created_at:"2026-11-30T12:00:00Z",status:"confirmed",previous:"planning"},
    {trip_id:"a",created_at:"2026-12-05T10:00:00Z",status:"travelling",previous:"confirmed"},
    {trip_id:"a",created_at:"2026-12-12T10:00:00Z",status:"completed",previous:"travelling"},
    {trip_id:"b",created_at:"2026-06-30T23:10:00Z",status:"confirmed",previous:null}
  ];
  assert.deepEqual(confirmationDates(events), {a:"2026-11-30",b:"2026-07-01"});
  assert.deepEqual(businessMonths("2027-01-03"), ["2027-01","2026-12"]);
});

test("separates dated sales, monthly receipts and outstanding amounts; never mixes currencies", () => {
  const data = {confirmedOn:{a:"2026-12-01",b:"2026-11-28",c:"2026-12-02",d:"2026-12-01",e:"2026-12-02"},receipts:[
    {trip_id:"b",paid_on:"2026-12-08",amount:25,kind:"commission_payment"},
    {trip_id:"a",paid_on:"2026-12-09",amount:5,kind:"commission_refund"},
    {trip_id:"a",paid_on:"2026-11-30",amount:50,kind:"commission_payment"}
  ]};
  const rows = [trip("a", {commission_confirmed:80}),trip("b"),trip("c",{currency:"USD",archived_at:"2026-12-10"}),
    trip("d",{status:"cancelled"}),trip("e",{total_amount:null,payable_total:null,commission_expected:null}),trip("f")];
  const result = summarizeBusiness(rows,data,businessRange("month","2026-12-12"));
  assert.deepEqual(Object.fromEntries(result.sales), {EUR:110000,USD:110000});
  assert.deepEqual(Object.fromEntries(result.expected), {EUR:8000,USD:10000});
  assert.deepEqual(Object.fromEntries(result.received), {EUR:2000});
  assert.deepEqual(Object.fromEntries(result.pending.result), {});
  assert.equal(result.undated,1);
  assert.equal(result.missingAmounts,1);
  assert.equal(result.missingCommissions,1);
  assert.equal(summarizeBusiness(rows,data,businessRange("month","2026-11-12")).sold.length,0);
  assert.equal(summarizeBusiness(rows,{...data,receipts:null},businessRange("month","2026-12-12")).received,null);
});

test("renders the panel months, labels and empty / unavailable states", () => {
  const props = {today:"2026-12-12",finance:[trip("a")],data:{confirmedOn:{a:"2026-12-01"},receipts:[]},loading:false};
  const html = renderToStaticMarkup(React.createElement(Overview,props));
  for (const visible of ["Negócio","Vendas confirmadas","Comissão prevista","Comissão recebida","Comissão por receber","1 reserva confirmada","Mês anterior","Este ano","Desde o início","Ver reservas confirmadas"]) assert.ok(html.includes(visible),visible);
  assert.match(renderToStaticMarkup(React.createElement(Overview,{...props,data:null})),/Não foi possível carregar/);
  assert.match(renderToStaticMarkup(React.createElement(Overview,{...props,finance:[]})),/0 reservas confirmadas/);
});

test("dashboard protects CRM data and retains existing sections if a financial read fails", async () => {
  mocks["@/lib/crm-office-api"] = {
    crmConfig: async request => { if (!request.headers.get("authorization")) throw new Error("401"); return {}; },
    privateJson: data => Response.json(data,{headers:{"Cache-Control":"private, no-store"}}),
    failure: () => new Response(null,{status:401}),
    rows: async (_config,table,query) => {
      if (table === "crm_activity") {
        assert.match(query.get("select"),/previous:details->>previous_status/);
        return [{trip_id:"a",created_at:"2026-12-12T10:00:00Z",status:"confirmed",previous:"planning"}];
      }
      if (table === "crm_payment_receipts") {
        assert.match(query.get("paid_on"),/^lte\./);
        assert.equal(query.getAll("paid_on").length,1);
        throw new Error("Unavailable");
      }
      return [];
    }
  };
  const {GET} = require("../src/app/api/crm/dashboard/route");
  assert.equal((await GET(new Request("https://example.test/"))).status,401);
  const response = await GET(new Request("https://example.test/",{headers:{authorization:"test"}}));
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  const data = await response.json();
  assert.deepEqual(data.business,{confirmedOn:{a:"2026-12-12"},receipts:null});
  assert.deepEqual(data.payments,[]);
  assert.deepEqual(data.proposals,[]);
});

test("current year begins on 1 January; all time includes older history but not future dates", () => {
  const today = "2027-01-03";
  const rows = [trip("old"),trip("last"),trip("a"),trip("future")];
  const data = {confirmedOn:{old:"2025-08-03",last:"2026-09-10",a:"2027-01-01",future:"2027-01-04"},
    receipts:[
      {trip_id:"old",paid_on:"2025-08-05",amount:10,kind:"commission_payment"},
      {trip_id:"last",paid_on:"2026-11-08",amount:20,kind:"commission_payment"},
      {trip_id:"last",paid_on:"2027-01-03",amount:30,kind:"commission_payment"},
      {trip_id:"future",paid_on:"2027-01-04",amount:40,kind:"commission_payment"}
    ]};
  assert.deepEqual(businessRange("previous",today),{from:"2026-12-01",through:"2026-12-31"});
  assert.deepEqual(businessRange("previous","2028-03-03"),{from:"2028-02-01",through:"2028-02-29"});
  const year = summarizeBusiness(rows,data,businessRange("year",today));
  const all = summarizeBusiness(rows,data,businessRange("all",today));
  assert.deepEqual(year.sold.map(row=>row.trip_id),["a"]);
  assert.deepEqual(all.sold.map(row=>row.trip_id),["a","last"]);
  assert.deepEqual(summarizeBusiness(rows,data,businessRange("history",today)).sold.map(row=>row.trip_id),["a","last","old"]);
  assert.equal(year.received.get("EUR"),3000);
  assert.equal(all.received.get("EUR"),5000);
  assert.deepEqual(year.pending,all.pending);
});
