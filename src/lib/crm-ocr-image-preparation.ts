/** Local image preparation. Originals remain untouched; every selected page must succeed. */
export const ocrPhotoAccept = "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif";
export const ocrFileLimit = 15 * 1024 * 1024;
export type PhotoEdit = { turn: 0 | 90 | 180 | 270; left: number; top: number; right: number; bottom: number };
export const initialPhotoEdit: PhotoEdit = {turn:0,left:0,top:0,right:0,bottom:0};
type PhotoKind = "pdf" | "image/jpeg" | "image/png" | "image/webp" | "heic";
export function moveItem<T>(items:readonly T[],from:number,to:number):T[] {
  const copy=[...items];
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=copy.length||to>=copy.length)return copy;
  const [item]=copy.splice(from,1);copy.splice(to,0,item);return copy;
}
export function photoKind(file: Pick<File, "type" | "name">): PhotoKind | null {
  const format=file.type.toLowerCase(),name=file.name.toLowerCase(),unknown=!format||format==="application/octet-stream";
  if(format==="application/pdf" || (unknown && name.endsWith(".pdf"))) return "pdf";
  if(format==="image/heic" || format==="image/heif" || (unknown && /\.hei[cf]$/.test(name))) return "heic";
  if(format==="image/jpeg" || format==="image/jpg" || (unknown && /\.jpe?g$/.test(name))) return "image/jpeg";
  if(format==="image/png" || (unknown && name.endsWith(".png"))) return "image/png";
  if(format==="image/webp" || (unknown && name.endsWith(".webp"))) return "image/webp";
  return null;
}
export function validationError(files: File[], maxFiles: number, asPdf: boolean): string {
  if(!files.length || files.length>maxFiles) return "Seleciona entre 1 e "+maxFiles+" ficheiros.";
  if(files.some(file=>!file.size || file.size>ocrFileLimit || !photoKind(file))) return "Usa PDF, JPG, PNG, WebP ou HEIC/HEIF, até 15 MB por ficheiro.";
  if(files.reduce((sum,file)=>sum+file.size,0)>60*1024*1024) return "Seleciona até 60 MB no total.";
  if(asPdf&&files.some(file=>photoKind(file)==="pdf"))return "Para juntar fotografias, seleciona apenas imagens (não PDFs).";
  return "";
}

export function photoGeometry(width:number,height:number,edit:PhotoEdit,maxSide:number) {
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1||!Number.isFinite(maxSide)||maxSide<1)throw Error("Dimensões de imagem inválidas.");
  if(![0,90,180,270].includes(edit.turn)||[edit.left,edit.top,edit.right,edit.bottom].some(n=>!Number.isFinite(n)||n<0||n>40))throw Error("Recorte inválido.");
  const rotated=edit.turn===90||edit.turn===270;
  const w=rotated?height:width,h=rotated?width:height;
  const x=w*edit.left/100,y=h*edit.top/100,cropWidth=w*(100-edit.left-edit.right)/100,cropHeight=h*(100-edit.top-edit.bottom)/100;
  const scale=Math.min(1,maxSide/Math.max(cropWidth,cropHeight));
  return {x,y,cropWidth,cropHeight,w,h,scale,outWidth:Math.max(1,Math.round(cropWidth*scale)),outHeight:Math.max(1,Math.round(cropHeight*scale))};
}

export async function decodeOcrPhoto(file:File):Promise<ImageBitmap> {
  const kind=photoKind(file);
  if(!kind||kind==="pdf")throw Error("Seleciona uma fotografia.");
  if(!file.size||file.size>ocrFileLimit)throw Error("A fotografia excede os 15 MB ou está vazia.");
  try {
    let image:ImageBitmap;
    try{image=await createImageBitmap(file);}
    catch(nativeFailure){
      if(kind!=="heic")throw nativeFailure;
      // Preserve the unmodified LGPL decoder as a separately replaceable runtime module.
      // Prefer native iPhone/Safari decoding; no decoder network request unless needed.
      const decoderUrl="/ocr-assets/heic/heic-to.mjs";
      const decoder:Pick<typeof import("heic-to/csp"),"heicTo">=await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ decoderUrl);
      image=await decoder.heicTo({blob:file,type:"bitmap"});
    }
    if(!image.width||!image.height){image.close();throw Error("Imagem sem dimensões.");}
    return image;
  }catch{throw Error("Não foi possível abrir a imagem «"+file.name+"». Nenhuma página será ignorada.");}
}

export function drawOcrPhoto(canvas:HTMLCanvasElement,image:ImageBitmap,edit:PhotoEdit,maxSide=3600) {
  const g=photoGeometry(image.width,image.height,edit,maxSide);
  canvas.width=g.outWidth;canvas.height=g.outHeight;
  const ctx=canvas.getContext("2d",{alpha:false});
  if(!ctx)throw Error("Não foi possível preparar a imagem.");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.scale(g.outWidth/g.cropWidth,g.outHeight/g.cropHeight);
  ctx.translate(g.w/2-g.x,g.h/2-g.y);
  ctx.rotate(edit.turn*Math.PI/180);
  ctx.drawImage(image,-image.width/2,-image.height/2);
}

function asJpeg(canvas:HTMLCanvasElement):Promise<Blob>{
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error("Não foi possível converter a imagem.")),"image/jpeg",.96));
}
const unchanged=(edit:PhotoEdit)=>!edit.turn&&!edit.left&&!edit.top&&!edit.right&&!edit.bottom;
const jpegName=(name:string)=>name.replace(/\.[^.]+$/,"")+"-preparado.jpg";

export async function prepareOcrFiles(files:File[],edits:PhotoEdit[],asPdf:boolean,maxFiles:number,signal?:AbortSignal):Promise<File[]> {
  const invalid=validationError(files,maxFiles,asPdf);
  if(invalid)throw Error(invalid);
  const output:File[]=[];
  // Deliberately process sequentially: phone memory remains bounded and the output order is explicit.
  const pdf=asPdf?await (await import("pdf-lib")).PDFDocument.create():null;
  for(let i=0;i<files.length;i++){
    signal?.throwIfAborted();
    const file=files[i],kind=photoKind(file),edit=edits[i]??initialPhotoEdit;
    if(kind==="pdf"){
      if(await file.slice(0,5).text()!=="%PDF-")throw Error("PDF inválido: "+file.name);
      output.push(file.type==="application/pdf"?file:new File([file],file.name,{type:"application/pdf"}));
      continue;
    }
    const image=await decodeOcrPhoto(file);
    const canvas=document.createElement("canvas");
    try {
      signal?.throwIfAborted();
      if(!pdf&&kind!=="heic"&&unchanged(edit)){
        output.push(file.type===kind?file:new File([file],file.name,{type:kind!}));
        continue;
      }
      drawOcrPhoto(canvas,image,edit);
      const blob=await asJpeg(canvas);
      signal?.throwIfAborted();
      if(pdf){
        const picture=await pdf.embedJpg(await blob.arrayBuffer());
        // Fit to standard A4 with margins; keep aspect ratio and use landscape when appropriate.
        const landscape=picture.width>picture.height;
        const width=landscape?841.89:595.28,height=landscape?595.28:841.89;
        const page=pdf.addPage([width,height]);
        const ratio=Math.min((width-20)/picture.width,(height-20)/picture.height);
        const w=picture.width*ratio,h=picture.height*ratio;
        page.drawImage(picture,{x:(width-w)/2,y:(height-h)/2,width:w,height:h});
      }else{
        const prepared=new File([blob],jpegName(file.name),{type:"image/jpeg"});
        if(prepared.size>ocrFileLimit)throw Error("A imagem preparada excede os 15 MB. Seleciona uma fotografia menor.");
        output.push(prepared);
      }
    }finally{image.close();canvas.width=canvas.height=0;}
  }
  signal?.throwIfAborted();
  if(pdf){
    if(pdf.getPageCount()!==files.length)throw Error("A conversão não inclui todas as páginas. Não foi criado nenhum PDF.");
    const bytes=await pdf.save();
    signal?.throwIfAborted();
    if(bytes.byteLength>ocrFileLimit)throw Error("O PDF preparado excede os 15 MB. Seleciona menos fotografias ou ficheiros menores.");
    return [new File([new Uint8Array(bytes)],"Fotografias-preparadas.pdf",{type:"application/pdf"})];
  }
  return output;
}
