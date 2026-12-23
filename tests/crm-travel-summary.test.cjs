const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {test} = require("node:test");
const ts = require("typescript");
const source = fs.readFileSync(path.join(__dirname,"../src/lib/crm-travel-summary.ts"),"utf8");
const mod = {exports:{}};
new Function("exports","module","require",ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod.exports,mod,require);
const {buildTravelSummary,eligibleTravelSummaryDocuments,travelSummaryAttachmentFits,travelSummaryPublicContact}=mod.exports;
const fields={destino:"Tóquio",periodo:"01/05/2027 – 07/05/2027",referencia:"TF-DEMO"};
const services=[
  {service_type:"flight",title:"Flight",starts_on:"2027-05-01",ends_on:"2027-05-02",booking:{status:"confirmed",flight_number:"FA123",origin:"LIS",destination_airport:"NRT",departure_time:"09:45",arrival_time:"08:30",pnr:"SECRET123"},cost:100},
  {service_type:"accommodation",title:"Hotel Example",starts_on:"2027-05-02",ends_on:"2027-05-07",booking:{city:"Tóquio",board:"PA",status:"confirmed"}},
  {service_type:"insurance",title:"Seguro viagem",booking:{status:"pending"},starts_on:null,ends_on:null},
  {service_type:"transfer",title:"Transfer cancelado",booking:{status:"cancelled"},starts_on:"2027-05-02"},
  {service_type:"other",title:"Private notes",cost:900,starts_on:null,ends_on:null},
];
test("summary uses recorded facts, excludes cancelled, unrelated and internal fields",()=>{
  const {subject,body}=buildTravelSummary("pt",fields,services);
  assert.match(subject,/Tóquio/);assert.match(body,/TF-DEMO/);assert.match(body,/FA123 · LIS → NRT/);
  assert.match(body,/09:45/);assert.match(body,/08:30/);assert.match(body,/Hotel Example/);assert.match(body,/WhatsApp/);assert.match(body,/Seguro viagem · Por confirmar/);
  assert.doesNotMatch(body,/SECRET123|Private notes|Transfer cancelado|900|100/);
  assert.match(buildTravelSummary("en",fields,services).body,/To be confirmed/);
  assert.match(buildTravelSummary("fr",{},[]).body,/Aucun service/);
  assert.doesNotMatch(buildTravelSummary("pt",{},[]).body,/undefined|null|\{\{/);
});
test("only unassigned PDFs within current trip are candidates",()=>{
  const base={id:"doc",trip_id:"trip",drive_file_id:"nas_0db8e857-4aec-4407-a3b6-6b41f9d2543d",file_name:"Voucher Hotel.pdf",mime_type:"application/pdf"};
  const docs=[base,{...base,id:"other",trip_id:"another"},{...base,id:"invoice",invoice_client_id:"client"},{...base,id:"passport",file_name:"Passaportes.pdf"},{...base,id:"faturas",file_name:"Faturas.pdf"},{...base,id:"image",mime_type:"image/png"},{...base,id:"drive",drive_file_id:"external-google-id"}];
  assert.deepEqual(eligibleTravelSummaryDocuments("trip",docs),[base]);
});
test("attachment limits prevent silent omission; public contact QR is fixed",()=>{
  assert.equal(travelSummaryAttachmentFits([{size:3_800_000}]),true);
  assert.equal(travelSummaryAttachmentFits([{size:3_800_000},{size:1}]),false);
  assert.equal(travelSummaryAttachmentFits(Array(11).fill({size:1})),false);
  assert.equal(travelSummaryAttachmentFits([{size:0}]),false);
  assert.match(travelSummaryPublicContact,/^https:\/\/wa\.me\/\d+$/);
});
