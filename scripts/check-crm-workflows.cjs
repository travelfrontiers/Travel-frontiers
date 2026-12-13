const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
function load(name){
  const source=fs.readFileSync("src/lib/"+name+".ts","utf8");
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const exports={};
  Function("exports","require",js)(exports,path=>load(path.replace(/^\.\//,"")));
  return exports;
}
const {validQuotas,matchesPlan,attributed}=load("crm-payment-split");
const ids=["a","b","c"];
const shares={a:103599,b:88600,c:65000};
const prices={
  a:{base:102000,extras:[{label:"eSIM",amount:1599}],deadline:"2027-03-31"},
  b:{base:88600,extras:[]},c:{base:60000,extras:[{label:"Bagagem",amount:5000}]}
};
assert(validQuotas(shares,ids,257199));
assert(!validQuotas(shares,ids,257200));
assert(matchesPlan(prices,shares,ids));
assert(!matchesPlan({...prices,a:{...prices.a,deadline:"2027-02-29"}},shares,ids));
assert(!matchesPlan({...prices,a:{...prices.a,extras:[]}},shares,ids));
assert(!matchesPlan({...prices,b:{base:88601,extras:[{label:"bad",amount:-1}]}},shares,ids));
assert(!matchesPlan(prices,shares,["a","b","d"]));
const old={revision:2,quotas:shares,receipts:{}};
const before=JSON.stringify(old);
assert.deepEqual(attributed({id:"r",kind:"customer_refund",payer_id:"a",amount:15.99},old,ids),{a:1599});
assert.equal(JSON.stringify(old),before);
const {extractTripFieldsFromPdfText}=load("crm-trip-pdf");
const {services}=extractTripFieldsFromPdfText(`Transfer: Aeroporto ao hotel
Provider: ABC
Voucher: TR123
Pick-up: 12/04/2027 18:20
Atividade: Passeio de barco
Data: 13/04/2027
e-SIM - 10 GB
Fornecedor: Travel
Referência: ESIM01
Train: Kyoto to Tokyo
Date: 14/04/2027
Travel insurance: Silver Plus
Policy number: P123
Car rental: Compact
Start date: 2027-04-15
End date: 2027-04-17`);
assert.deepEqual(services.map(s=>s.service_type),["transfer","activity","other","other","insurance","other"]);
assert.equal(services[0].starts_on,"2027-04-12");
assert.equal(services[0].reference,"TR123");
assert.equal(services[1].reference,"");
assert.equal(services[2].reference,"ESIM01");
assert.equal(services[5].ends_on,"2027-04-17");
const facts=load("crm-itinerary-facts").crmItineraryFacts({destination:"Japão"},[
  ...services,{service_type:"flight",starts_on:"2027-04-10",ends_on:"2027-04-11",title:"Overnight"},
  {service_type:"flight",starts_on:"2027-04-16",booking:{status:"cancelled"},title:"Cancelled"}
]);
assert.deepEqual(facts.dias_transito,["2027-04-10","2027-04-11","2027-04-14"]);
assert(!facts.resumo.includes("Cancelled"));
assert(facts.resumo.indexOf("Overnight")<facts.resumo.indexOf("Aeroporto"));
const {invoiceSuggestion}=load("crm-invoice-suggestion");
const customers=[{id:"a",nif:"123456789"},{id:"b",nif:"987654321"}];
assert.deepEqual(invoiceSuggestion("NIF: 123 456 789\nTotal a pagar: 1.035,99 EUR",customers),{clientId:"a",total:"1.035,99"});
assert.equal(invoiceSuggestion("NIF: 123456789\nNIF: 987654321",customers).clientId,null);
const summary={currency:"EUR",commission_expected:200,commission_net:0,total_amount:1000};
const business=load("crm-business").summarizeBusiness([
  {...summary,trip_id:"a",status:"confirmed"},{...summary,trip_id:"b",status:"completed",commission_net:50},
  {...summary,trip_id:"c",status:"travelling"}],{confirmedOn:{a:"2026-01-01",b:"2026-01-02",c:"2026-01-03"},receipts:[]},{through:"2026-12-13"});
assert.equal(business.expected.get("EUR"),60000);
assert.equal(business.pending.result.get("EUR"),15000);
console.log("PASS: traveller prices, extras, invoice matching, refunds, service extraction, transit days, commission timing");
const suggest=load("crm-service-suggestion").serviceSuggestion;
assert.deepEqual(suggest("PVP: € 10,20\nNET: 9.10 EUR"),{currency:"EUR",sale_price:"10.20",net_cost:"9.10"});
assert.deepEqual(suggest("PVP: 10,20 USD\nNET: 9.10 EUR"),{});
assert.deepEqual(suggest("Total: € 100,00"),{});
assert.equal(extractTripFieldsFromPdfText("Transfer\nLisboa ao hotel\nData: 14/04/2027").services[0].starts_on,"2027-04-14");
