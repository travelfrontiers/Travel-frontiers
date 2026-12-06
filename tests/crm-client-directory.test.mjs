import test from "node:test";
import assert from "node:assert/strict";
import { activeClientTravel, clientPage, directoryDocumentFlags, latestDocumentExpiries, matchesClientSearch, normalizeClientSearch } from "../src/lib/crm-client-directory.ts";

test("search tolerates accents, reversed words, formatted phone and booking separators", () => {
  assert.equal(normalizeClientSearch(" Açúcar / Viagem Àsia "), "acucar viagem asia");
  assert.equal(matchesClientSearch("asia acucar", ["Açúcar Ásia"], null, []), true);
  assert.equal(matchesClientSearch("351210000001", [], "+351 210 000 001", []), true);
  assert.equal(matchesClientSearch("AAA12345", [], null, ["AAA-12345"]), true);
  assert.equal(matchesClientSearch("AAA99999", [], null, ["AAA-12345"]), false);
});
test("25 per page, clamped if results shrink, without storing customer records", () => {
  const values = Array.from({length:300},(_,i) => i+1);
  assert.deepEqual(clientPage(values,1).items, values.slice(0,25));
  assert.deepEqual(clientPage(values,2).items, values.slice(25,50));
  assert.equal(clientPage(values,12).end,300);
  assert.equal(clientPage(values.slice(0,26),12).page,2);
  assert.deepEqual(clientPage([],1).items,[]);
});
test("only booked, not archived or completed, trips are flagged; ongoing first", () => {
  const fields={archived_at:null,status:"confirmed",departure_date:"2027-01-03",return_date:"2027-01-09"};
  const current={...fields,status:"travelling",departure_date:"2026-12-01",return_date:"2026-12-08"};
  assert.deepEqual(activeClientTravel([{...fields,archived_at:"2026-12-06"},fields,current,{...fields,status:"planning"},{...fields,status:"cancelled"},{...fields,departure_date:"2026-12-01",return_date:"2026-12-05"}],"2026-12-06"), [current,fields]);
});
test("expiry flags distinguish renewal history, upcoming expiry and travel margin", () => {
  const latest=latestDocumentExpiries([
    {document_type:"passport",expires_on:"2025-01-01"},
    {document_type:"passport",expires_on:"2027-05-01"},
    {document_type:"identity_card",expires_on:"2026-12-10"},
  ]);
  assert.deepEqual(directoryDocumentFlags(latest,"2026-12-06","2027-01-05","2027-06-01"), {expired:false,expiring:true,passportReview:true});
  assert.equal(directoryDocumentFlags(latest,"2026-12-11","2027-01-10","2027-05-01").expired,true);
  assert.equal(directoryDocumentFlags(latest,"2026-12-11","2027-01-10","2027-05-01").passportReview,false);
  assert.equal(directoryDocumentFlags(new Map(),"2026-12-06","2027-01-05","2027-06-01").passportReview,false);
});
