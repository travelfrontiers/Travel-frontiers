"use client";
import {useEffect,useRef,useState} from "react";
import {officeSecondary as secondary} from "@/lib/crm-office-types";
import {decodeOcrPhoto,drawOcrPhoto,initialPhotoEdit,photoKind,prepareOcrFiles,type PhotoEdit} from "@/lib/crm-ocr-image-preparation";

type Margin="left"|"right"|"top"|"bottom";
const margins:{id:Margin;label:string}[]=[{id:"left",label:"Esquerda"},{id:"right",label:"Direita"},{id:"top",label:"Topo"},{id:"bottom",label:"Fundo"}];

function PhotoPreview({file,edit,change,disabled,index}:{file:File;edit:PhotoEdit;change:(edit:PhotoEdit)=>void;disabled:boolean;index:number}) {
  const preview=useRef<HTMLCanvasElement>(null);
  const [image,setImage]=useState<ImageBitmap|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true,bitmap:ImageBitmap|undefined;
    void decodeOcrPhoto(file).then(decoded=>{
      bitmap=decoded;if(active)setImage(decoded);else decoded.close();
    }).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:"Imagem indisponível.");});
    return()=>{active=false;bitmap?.close();};
  },[file]);
  useEffect(()=>{
    let active=true;
    if(image&&preview.current)void Promise.resolve().then(()=>{
      if(active&&preview.current)drawOcrPhoto(preview.current,image,edit,570);
    }).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:"Imagem indisponível.");});
    return()=>{active=false;};
  },[image,edit]);
  return <article className="min-w-0 space-y-2 rounded-lg border border-slate-200 bg-white p-3">
    <strong className="block break-all text-xs">Página {index+1} · {file.name}</strong>
    {error?<p role="alert" className="text-sm text-red-700">{error}</p>:<>
      {!image&&<p role="status" className="text-sm">A preparar pré-visualização…</p>}
      <canvas ref={preview} aria-label={"Pré-visualização da fotografia "+(index+1)} className={"mx-auto max-h-80 max-w-full object-contain "+(!image?"hidden":"")}/>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondary+" min-h-11"} disabled={!image||disabled} onClick={()=>change({...initialPhotoEdit,turn:((edit.turn+270)%360) as PhotoEdit["turn"]})}>↶ Rodar</button>
        <button type="button" className={secondary+" min-h-11"} disabled={!image||disabled} onClick={()=>change({...initialPhotoEdit,turn:((edit.turn+90)%360) as PhotoEdit["turn"]})}>Rodar ↷</button>
        <button type="button" className={secondary+" min-h-11"} disabled={!image||disabled} onClick={()=>change({...initialPhotoEdit})}>Repor original</button>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">Recortar margens</summary>
        <div className="grid gap-3 pt-2 sm:grid-cols-2">
          {margins.map(({id,label})=><label key={id} className="space-y-1 text-xs">{label} · {edit[id]}%<input className="block w-full" type="range" min={0} max={40} step={1} value={edit[id]} disabled={!image||disabled} onChange={event=>change({...edit,[id]:Number(event.currentTarget.value)})}/></label>)}
        </div>
      </details>
    </>}
  </article>;
}

export default function CrmOcrImagePreparation({files,edits,onEdit,onMove,combine,onCombine,requireCombined,maxFiles,disabled}:{files:File[];edits:PhotoEdit[];onEdit:(index:number,edit:PhotoEdit)=>void;onMove:(from:number,to:number)=>void;combine:boolean;onCombine?:(combine:boolean)=>void;requireCombined?:boolean;maxFiles:number;disabled:boolean}) {
  const photos=files.map((file,index)=>({file,index})).filter(({file})=>photoKind(file)!=="pdf"&&photoKind(file)!==null);
  const allPhotos=photos.length===files.length;
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function downloadPdf(){
    setBusy(true);setError("");
    try{
      const [file]=await prepareOcrFiles(files,edits,true,maxFiles);
      const url=URL.createObjectURL(file),link=document.createElement("a");
      link.href=url;link.download=file.name;link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível criar o PDF.");}
    finally{setBusy(false);}
  }
  if(!photos.length)return null;
  return <section className="space-y-3 rounded-xl border border-slate-200 p-3" aria-label="Preparar fotografias antes da leitura">
    <div><h4 className="font-semibold text-sm">Preparar fotografias</h4>
      <p className="text-xs text-slate-500">Revê todas as páginas. Rodar e recortar só altera uma cópia para a leitura; o original permanece intacto.</p></div>
    <div className="grid gap-3 md:grid-cols-2">
      {photos.map(({file,index})=><div key={index+":"+file.name+":"+file.lastModified+":"+file.size} className="min-w-0 space-y-2">
        <PhotoPreview file={file} index={index} edit={edits[index]??initialPhotoEdit} change={edit=>onEdit(index,edit)} disabled={disabled||busy}/>
        {allPhotos&&files.length>1&&<div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={disabled||busy||index===0} onClick={()=>onMove(index,index-1)}>Página acima</button><button type="button" className={secondary} disabled={disabled||busy||index===files.length-1} onClick={()=>onMove(index,index+1)}>Página abaixo</button></div>}
      </div>)}
    </div>
    {allPhotos&&<div className="flex flex-wrap items-center gap-3">
      {requireCombined?<p className="text-xs">As fotografias vão ser reunidas num único PDF, pela ordem apresentada.</p>:
        onCombine&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 appearance-auto" checked={combine} disabled={disabled||busy} onChange={event=>onCombine(event.currentTarget.checked)}/> Converter fotografias num PDF para leitura</label>}
      <button type="button" disabled={disabled||busy} className={secondary+" min-h-11"} onClick={()=>void downloadPdf()}>{busy?"A criar PDF…":"Descarregar PDF das fotos"}</button>
    </div>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}
