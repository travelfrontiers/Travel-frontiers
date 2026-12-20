const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");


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

test("billing scenarios",()=>require("./crm-billing.test.ts"));
test("PDF distinguishes outbound arrivals, booking totals and ambiguous amounts",()=>{
  const read=require("../src/lib/crm-trip-pdf").extractTripFieldsFromPdfText;
  const item=read("Partida 03/09/2027\nChegada 04/09/2027\nRegresso 12/09/2027\nTotal a pagar 250,00 €\nTotal da reserva 1.500,00 €");
  assert.equal(item.return_date,"2027-09-12");
  assert.equal(Number(item.total_amount),1500);
  assert.equal(read("Partida 03/09/2027\nChegada 04/09/2027").return_date,"");
  assert.equal(read("Total 150 00 €").total_amount,"");
  assert.equal(read("Total a pagar 250,00 €").total_amount,"");
  assert.equal(read("2 adultos\nTotal 750 €\npor pessoa\nTotal 1.500 €").total_amount,"1500");
  assert.equal(read("Booking total USD 1,500.10").total_amount,"1500.10");
  const conflict=read("Total da reserva 500 EUR\nBooking total 500 USD");
  assert.equal(conflict.total_amount,"");
  assert.match(conflict.warnings[0],/EUR.*USD/);
});
test("payment defaults respect removal, refunds and unassigned groups",()=>{
  const {attributed}=require("../src/lib/crm-payment-split");
  const settings={receipts:{}};
  const item={kind:"customer_payment",amount:10.20,id:"p",payer_id:null};
  assert.deepEqual(attributed(item,settings,["a"]),{a:1020});
  assert.deepEqual(attributed({...item,kind:"customer_refund"},settings,["a"]),{a:1020});
  for(const ids of [["a","b"],["guest-1"],[]])assert.equal(attributed(item,settings,ids),null);
  settings.receipts.p={kind:item.kind,shares:{}};
  assert.equal(attributed(item,settings,["a"]),null);
});
test("paid insurance uses its own date and debt excludes archived trips",()=>{
  const {summarizeBusiness,businessRange}=require("../src/lib/crm-business");
  const {hasPendingBalance}=require("../src/lib/crm-finance");
  const trip={trip_id:"a",status:"completed",currency:"EUR",commission_expected:80,commission_net:50,balance:70,
    additional_commissions:[{currency:"EUR",amount:20,received:20,paid_on:"2026-12-01"},{currency:"USD",amount:40,received:40}]};
  const data={confirmedOn:{a:"2026-10-01"},receipts:[{trip_id:"a",kind:"commission_payment",amount:60,paid_on:"2026-11-02"},{trip_id:"a",kind:"commission_refund",amount:10,paid_on:"2026-11-03"}]};
  const month=summarizeBusiness([trip],data,businessRange("month","2026-12-20"));
  assert.deepEqual(Object.fromEntries(month.received),{EUR:2000});
  assert.equal(month.pending.result.get("EUR"),3000);
  assert.equal(month.undatedInsurance.get("USD"),4000);
  assert.equal(summarizeBusiness([trip],data,businessRange("year","2026-12-20")).received.get("EUR"),7000);
  assert(hasPendingBalance(trip));
  for(const extra of [{archived_at:"today"},{status:"cancelled"},{balance:null},{balance:-1}])assert(!hasPendingBalance({...trip,...extra}));
});
test("Telegram points to each instalment",async()=>{
  const {buildActions}=await import("../src/lib/crm-operations-engine.mjs");
  const payments=["a","b"].map(id=>({id,trip_id:"t",due_on:"2027-01-01",amount_remaining:10,currency:"EUR"}));
  const links=buildActions({today:"2027-01-01",payments,trips:[{id:"t",status:"confirmed"}],leads:[],tasks:[],proposals:[],services:[]});
  assert.deepEqual(links.filter(l=>l.kind==="payment").map(l=>new URL(l.url).searchParams.get("tf_payment")),["a","b"]);
});
test("post-trip releases pre-send failures and holds uncertain SMTP jobs",async()=>{
  const results=[];
  Object.assign(process.env,{CRM_POST_TRIP_ENABLED:"true",VERCEL_ENV:"production",CRM_POST_TRIP_START_FROM:"2026-01-01",CRM_POST_TRIP_TOKEN_SECRET:"x".repeat(36),CRON_SECRET:"demo"});
  mocks["@/lib/crm-api"]={supabaseAdminConfig:()=>({})};
  mocks["@/lib/crm-office-api"]={privateJson:(data,status)=>Response.json(data,{status}),dateOnly:()=>true,rpc:async (db,name,p)=>{
    if(name==="crm_post_trip_claim")return ["offline","paused","timeout","sent","uncertain"].map(trip_id=>({trip_id,kind:"invite",full_name:trip_id}));
    if(name==="crm_post_trip_ready"){if(p.p_trip==="offline")throw Error();return p.p_trip!=="paused";}
    if(p.p_trip==="uncertain")throw Error();
    results.push([p.p_trip,p.p_result]);
  }};
  mocks["@/lib/crm-mailbox"]={smtpTransport:()=>({smtp:{close(){},sendMail:async msg=>{
    if(msg.to.name==="timeout")throw Error();return {accepted:["test"]};
  }}})};
  mocks["@/lib/crm-email-context"]={validEmail:()=>true};
  mocks["@/lib/crm-post-trip"]={inviteToken:()=>"",tokenHash:()=>"",mailFor:()=>({})};
  const {GET}=require("../src/app/api/crm/post-trip/send/route");
  const response=await GET(new Request("https://example.invalid/",{headers:{authorization:"Bearer demo"}}));
  assert.deepEqual(await response.json(),{sent:1,skipped:1,review:3});
  assert.deepEqual(results,[["offline","skipped"],["paused","skipped"],["sent","sent"]]);
});
