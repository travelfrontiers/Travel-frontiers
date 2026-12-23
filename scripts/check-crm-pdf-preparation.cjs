const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { PDFDocument, PDFName, degrees } = require("pdf-lib");
const root = path.resolve(__dirname, "..");
const modules = new Map();
function load(filename) {
  const full = path.join(root, filename);
  if (modules.has(full)) return modules.get(full).exports;
  const source = ts.transpileModule(fs.readFileSync(full, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} }; modules.set(full, mod);
  const localRequire = name => name === "pdf-lib" ? require(name) :
    name.startsWith(".") ? load(path.join(path.dirname(filename), name + ".ts")) : require(name);
  new Function("require", "module", "exports", source)(localRequire, mod, mod.exports);
  return mod.exports;
}
async function fixture(name, widths, options = {}) {
  const doc = await PDFDocument.create();
  widths.forEach((width, index) => {
    const page = doc.addPage([width, 800]);
    if (index === 0 && options.rotation) page.setRotation(degrees(options.rotation));
  });
  if (options.signed) {
    // Compressed signature dictionary is found structurally, even without visible raw /ByteRange.
    const marker = doc.context.obj({ Type: "Sig", ByteRange: [0, 100, 200, 300] });
    doc.catalog.set(PDFName.of("TestSignature"), doc.context.register(marker));
  }
  if (options.form) doc.getForm().createTextField("keep-me");
  if (options.encrypted) doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: "Standard", V: 1 }));
  const bytes = await doc.save({ useObjectStreams: options.streams !== false, updateFieldAppearances: false });
  return new File([bytes], name, { type: "application/pdf" });
}
async function main() {
  const { parsePdfPages, preparePdf, optimizePdf, pdfPageCount, canPrepareStoredPdf } = load("src/lib/crm-prepare-pdf.ts");
  assert.deepEqual(parsePdfPages("3,1-2", 4), [2,0,1]);
  assert.deepEqual(parsePdfPages("", 3), [0,1,2]);
  for (const invalid of ["0", "5", "3-1", "1,1", "1,b", "1,,2", "1-9", "2x"])
    assert.throws(() => parsePdfPages(invalid, 4));
  const fileA = await fixture("Voucher.pdf", [300,400,500], { rotation: 90 });
  const fileB = await fixture("Roteiro.pdf", [200,250]);
  const originalA = Buffer.from(await fileA.arrayBuffer());
  assert.equal(await pdfPageCount(fileA), 3);
  const merged = await preparePdf([{file:fileB,pages:"2,1"}, {file:fileA,pages:"1,3",rotation:90}], "Dossiê");
  assert.equal(merged.name, "Dossiê.pdf"); assert.equal(merged.type,"application/pdf");
  const parsed = await PDFDocument.load(await merged.arrayBuffer());
  assert.deepEqual(parsed.getPages().map(page=>page.getWidth()),[250,200,300,500]);
  assert.deepEqual(parsed.getPages().map(page=>page.getRotation().angle),[0,0,180,90]);
  assert.deepEqual(Buffer.from(await fileA.arrayBuffer()),originalA);
  await assert.rejects(preparePdf([{file:fileA,pages:"4"}],"Bad"), /intervalo/);
  const uncompressed = await fixture("Grande.pdf", Array.from({length:50},(_,i)=>200+i), {streams:false});
  const light=await optimizePdf(uncompressed);
  assert.equal(light.reduced, true); assert.ok(light.file.size<uncompressed.size);
  assert.equal((await PDFDocument.load(await light.file.arrayBuffer())).getPageCount(), 50);
  const again=await optimizePdf(light.file);
  if (!again.reduced) assert.equal(again.file,light.file);
  else assert.ok(again.file.size<light.file.size);
  for (const [label, opts] of [["Assinado",{signed:true}],["Formulário",{form:true}],["Encriptado",{encrypted:true}]]) {
    const unsafe = await fixture(label+".pdf",[200],opts);
    await assert.rejects(preparePdf([{file:unsafe}],"Bad"), /protegido|assinatura|formulário|encriptado/i);
    await assert.rejects(optimizePdf(unsafe), /protegido|assinatura|formulário|encriptado/i);
  }
  const stored={id:"fake",drive_file_id:"nas_12345678-1234-4123-8123-123456789abc",file_name:"Reserva.pdf",mime_type:"application/pdf"};
  assert.equal(canPrepareStoredPdf(stored),true);
  assert.equal(canPrepareStoredPdf({...stored,invoice_client_id:"client"}),false);
  assert.equal(canPrepareStoredPdf({...stored,file_name:"Fatura 134.pdf"}),false);
  assert.equal(canPrepareStoredPdf({...stored,file_name:"Passaporte.pdf"}),false);
  assert.equal(canPrepareStoredPdf({...stored,drive_file_id:"legacy-id"}),false);
  assert.equal(canPrepareStoredPdf({...stored,mime_type:"image/png"}),false);
  // Render the actual component with a synthetic NAS. No client data, network or actual upload.
  const { JSDOM } = require("jsdom");
  const dom = new JSDOM("<!doctype html><div id='root'></div>", {url:"https://crm.example.invalid/"});
  global.window=dom.window; global.document=dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT=true;
  const React=require("react"), {createRoot}=require("react-dom/client");
  dom.window.HTMLCanvasElement.prototype.getContext=()=>({});
  const jsxSource=ts.transpileModule(fs.readFileSync(path.join(root,"src/components/crm-prepare-pdf.tsx"),"utf8"), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}
  }).outputText;
  const comp={exports:{}};
  const uploads=[]; let finalized=0; let saved=null; let failAssociation=true;
  const syntheticStored={...stored,id:"stored"};
  const fakeNas={
    downloadNasFile:async(_fetch,id)=>{assert.equal(id,stored.drive_file_id);return fileA;},
    uploadNasFile:async(_fetch,file,entity)=>{uploads.push({file,entity});return {association:"synthetic",receipt:"synthetic"};},
    finalizeNasFile:async(_fetch,receipt)=>{
      assert.equal(receipt.association,"synthetic");finalized++;
      if(failAssociation)throw Error("Falha sintética de associação");
      return {...syntheticStored,id:"saved",file_name:"Reserva - copia.pdf"};
    },
    isNasFile:()=>true,saveNasFile:()=>{},
  };
  const reactRequire=name=>{
    if(name==="@/lib/crm-office-types")return {officeButton:"button",officeInput:"input",officeSecondary:"secondary"};
    if(name==="@/lib/crm-nas-client")return fakeNas;
    if(name==="@/lib/crm-pdf-preparation-rules")return load("src/lib/crm-pdf-preparation-rules.ts");
    if(name==="@/lib/crm-prepare-pdf")return load("src/lib/crm-prepare-pdf.ts");
    if(name==="pdfjs-dist")return {GlobalWorkerOptions:{},getDocument:()=>({
      promise:Promise.resolve({numPages:3,getPage:async()=>({getViewport:({scale})=>({width:200*scale,height:400*scale}),render:()=>({promise:Promise.resolve(),cancel(){}})})}),
      destroy:async()=>{},
    })};
    return require(name);
  };
  new Function("require","module","exports",jsxSource)(reactRequire,comp,comp.exports);
  const component=comp.exports.default;
  const uiRoot=createRoot(document.getElementById("root"));
  const button=text=>Array.from(document.querySelectorAll("button")).find(b=>b.textContent===text);
  const click=async(element)=>React.act(async()=>{assert.ok(element);element.click();await new Promise(r=>setTimeout(r,25));});
  try {
    await React.act(async()=>uiRoot.render(React.createElement(component,{
      tripId:"trip",files:[syntheticStored,{...stored,id:"invoice",invoice_client_id:"other",file_name:"Fatura.pdf"}],
      authorizedFetch:()=>{throw Error("No live network");},disabled:false,onSaved:v=>{saved=v;},
    })));
    assert.match(document.body.textContent,/Preparar PDF/);
    const select=document.querySelectorAll("input[type=checkbox]");
    assert.equal(select.length,1); await click(select[0]);
    await click(button("Preparar cópia PDF"));
    assert.ok(button("Guardar na viagem").disabled);
    await click(document.querySelectorAll("input[type=checkbox]")[1]); 
    await click(button("Guardar na viagem"));
    assert.equal(uploads.length,1);assert.deepEqual(uploads[0].entity,{tripId:"trip"});
    assert.equal(saved,null);assert.match(document.body.textContent,/Falha sintética de associação/);
    failAssociation=false; await click(button("Concluir associação"));
    assert.equal(uploads.length,1);assert.equal(finalized,2);assert.equal(saved.id,"saved");
  } finally { await React.act(async()=>uiRoot.unmount());dom.window.close(); }
  console.log("OK: PDF page ordering, extraction, rotation, originals preserved, safe optimisation, signatures/forms/encryption refused, NAS-only non-invoice selection, simulated UI save and retry.");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
