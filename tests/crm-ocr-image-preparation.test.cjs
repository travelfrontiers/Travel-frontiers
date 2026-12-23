const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {PDFDocument}=require("pdf-lib");
const sharp=require("sharp");

function loadModule(mocks={}){
  const filename=path.join(__dirname,"../src/lib/crm-ocr-image-preparation.ts");
  const source=ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const mod={exports:{}};
  const resolve=name=>mocks[name]||require(name);
  new Function("require","module","exports",source)(resolve,mod,mod.exports);return mod.exports;
}

test("selection, page order, crop geometry and rotation are explicit",()=>{
  const util=loadModule();
  const heic=new File(["data"],"photo.HEIC",{type:""});
  const bad=new File(["data"],"bad.exe",{type:"application/octet-stream"});
  assert.equal(util.photoKind(heic),"heic");
  assert.match(util.validationError([bad],2,false),/PDF, JPG/);
  assert.match(util.validationError([heic,heic,heic],2,true),/entre 1 e 2/);
  assert.deepEqual(util.moveItem(["a","b","c"],0,2),["b","c","a"]);
  assert.deepEqual(util.moveItem(["a","b"],-1,0),["a","b"]);
  const geom=util.photoGeometry(1000,600,{turn:90,left:10,top:20,right:10,bottom:0},3600);
  assert.equal(geom.outWidth,480);assert.equal(geom.outHeight,800);assert.equal(geom.x,60);assert.equal(geom.y,200);
  assert.throws(()=>util.photoGeometry(100,50,{turn:45,left:0,right:0,bottom:0,top:0},3600),/Recorte/);
});

test("prepared photos create a PDF with every page; corrupt photos never silently disappear",async()=>{
  const jpeg=await sharp({create:{width:12,height:8,channels:3,background:"#ffffff"}}).jpeg().toBuffer();
  const origBitmap=globalThis.createImageBitmap,origDocument=globalThis.document;
  let heicCalls=0,closed=0;
  const fakeImage=()=>({width:1000,height:600,close(){closed++;}});
  globalThis.createImageBitmap=async file=>{if(file.name==="bad.jpg"||file.name==="second.HEIC")throw Error("unsupported");return fakeImage();};
  globalThis.document={createElement(type){
    assert.equal(type,"canvas");
    return {width:0,height:0,getContext:()=>({fillRect(){},scale(){},translate(){},rotate(){},drawImage(){}}),
      toBlob(callback){callback(new Blob([jpeg],{type:"image/jpeg"}));}};
  }};
  try{
    const util=loadModule({"/ocr-assets/heic/heic-to.mjs":{heicTo:async args=>{assert.equal(args.type,"bitmap");heicCalls++;return fakeImage();}}});
    const photoA=new File([jpeg],"first.jpg",{type:"image/jpeg"});
    const photoB=new File(["synthetic HEIC"],"second.HEIC",{type:"image/heic"});
    const bad=new File(["broken"],"bad.jpg",{type:"image/jpeg"});
    const [file]=await util.prepareOcrFiles([photoA,photoB],[util.initialPhotoEdit,{...util.initialPhotoEdit,turn:90}],true,2);
    const pdf=await PDFDocument.load(await file.arrayBuffer());
    assert.equal(pdf.getPageCount(),2);
    assert.equal(file.type,"application/pdf");
    assert.equal(heicCalls,1);assert.equal(closed,2);
    const [untouched]=await util.prepareOcrFiles([photoA],[util.initialPhotoEdit],false,2);
    assert.equal(untouched,photoA);
    await assert.rejects(util.prepareOcrFiles([photoA,bad],[],true,2),/bad.jpg/);
    const [converted]=await util.prepareOcrFiles([photoB],[],false,2);
    assert.equal(converted.type,"image/jpeg");assert.equal(heicCalls,2);
    const nativeHeic=new File(["native HEIC"],"native.HEIC",{type:"image/heic"});
    await util.prepareOcrFiles([nativeHeic],[],false,2);
    assert.equal(heicCalls,2,"Native HEIC support must avoid loading the fallback");
    const brokenPdf=new File(["not pdf"],"bad.pdf",{type:"application/pdf"});
    await assert.rejects(util.prepareOcrFiles([brokenPdf],[],false,2),/PDF inválido/);
    assert.match(util.validationError([photoA,brokenPdf],2,true),/apenas imagens/);
  }finally{globalThis.createImageBitmap=origBitmap;globalThis.document=origDocument;}
});
