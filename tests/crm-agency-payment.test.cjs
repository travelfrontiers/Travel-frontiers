const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");

// Synthetic IBANs: arbitrary zero-padded account numbers, with calculated NIB/IBAN
// check digits, not the agency's real bank details.
function fixture(code, account) {
  const bban = code + account.padStart(17, "0");
  const check = 98n - BigInt(bban + "252900") % 97n;
  return ("PT" + String(check).padStart(2, "0") + bban).match(/.{1,4}/g).join(" ");
}
// Portuguese IBAN check digits are PT50; construct a valid synthetic NIB.
function ptFixture(code, account) {
  const prefix = code + account.padStart(15, "0");
  return ("PT50" + prefix + String(98n - BigInt(prefix + "00") % 97n).padStart(2,"0")).match(/.{1,4}/g).join(" ");
}
const cgd = ptFixture("0035","90001"), abanca = ptFixture("0170","90002");
assert.equal(cgd,fixture("0035",cgd.replace(/ /g,"").slice(8)));
process.env.CRM_GUPITRAVEL_IBAN = cgd;
process.env.CRM_GUPITRAVEL_IBAN_ABANCA = abanca;

const nativeLoad = Module._load;
let authorized = true;
Module._load = function(specifier,...args) {
  if(specifier === "@/lib/crm-api") return {isAuthorizedStudioUser:async()=>authorized, supabaseAdminConfig:()=>({url:"https://synthetic.invalid",headers:{}})};
  if(specifier.startsWith("@/")) specifier = path.join(root,"src",specifier.slice(2));
  return nativeLoad.call(this,specifier,...args);
};
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename,"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
}).outputText,filename);
const { agencyPaymentDetails, agencyPaymentTemplate, includesCurrentAgencyAccounts, agencyIban } = require("../src/lib/crm-agency-payment.ts");
const { GET } = require("../src/app/api/crm/agency-iban/route.ts");
const { fillEmailTemplate, missingEmailFields, baseEmailTemplate } = require("../src/lib/crm-email-templates.ts");
const { formatCrmEmail } = require("../src/lib/crm-email-signature.ts");
const { precontractDocumentGroups } = require("../src/lib/crm-precontract-documents.ts");

test("copy APIs distinguish banks, preserve CGD default, and reject anonymous or invalid requests", async()=>{
  const req = bank => new Request("https://synthetic.invalid/api/crm/agency-iban"+(bank===undefined?"":"?bank="+bank));
  authorized=false; assert.equal((await GET(req("ABANCA"))).status,401);
  authorized=true;
  const response=await GET(req("CGD"));
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(await response.json(),{iban:cgd});
  assert.deepEqual(await (await GET(req())).json(),{iban:cgd});
  assert.deepEqual(await (await GET(req("ABANCA"))).json(),{iban:abanca});
  assert.equal((await GET(req("other"))).status,400);
  process.env.CRM_GUPITRAVEL_IBAN_ABANCA = cgd; // mismatched bank code
  assert.equal((await GET(req("ABANCA"))).status,503);
  assert.equal(agencyPaymentDetails("pt"),"");
  assert.equal(agencyIban("CGD"),cgd);
  process.env.CRM_GUPITRAVEL_IBAN_ABANCA=abanca;
});

test("generated emails show both verified alternatives and retain bank proof, without duplicates",()=>{
  const legacy="Olá {{cliente}},\nO pagamento pode ser efetuado por transferência bancária, preferencialmente através de Transferência Imediata.\nIBAN: segue em anexo.\n\nObrigado,\nTiago";
  const updated=agencyPaymentTemplate("precontract",legacy);
  assert.equal(agencyPaymentTemplate("precontract",updated),updated);
  assert.doesNotMatch(updated,/segue em anexo/);
  const fields={cliente:"Exemplo",dados_bancarios:agencyPaymentDetails("pt")};
  const body=fillEmailTemplate(updated,fields);
  const groups=precontractDocumentGroups(["IbanGupiTravel.pdf"]);
  const email=formatCrmEmail(body,"pt",null,"test-signature",groups);
  for(const rendered of [email.text,email.html]){
    assert.ok(rendered.includes(cgd));
    assert.ok(rendered.includes(abanca));
    assert.ok(rendered.includes("Comprovativo de IBAN da GupiTravel · CGD"));
    assert.equal(rendered.split(abanca).length,2);
  }
  assert.equal(includesCurrentAgencyAccounts(body),true);
  assert.equal(includesCurrentAgencyAccounts(body.replace(abanca,"")),false);
  assert.deepEqual(missingEmailFields(body),[]);
  assert.equal(agencyPaymentTemplate("invoice",legacy),legacy);
  for (const language of ["pt","en","fr"]) for(const key of ["quote","booking"]){
    const original=baseEmailTemplate(key,language).body;
    const template=agencyPaymentTemplate(key,original);
    assert.ok(template.indexOf("{{dados_bancarios}}") < template.indexOf("Tiago Ferreira"));
    const preview=fillEmailTemplate(template,{dados_bancarios:agencyPaymentDetails(language)});
    assert.ok(preview.includes(cgd)&&preview.includes(abanca));
  }
});
