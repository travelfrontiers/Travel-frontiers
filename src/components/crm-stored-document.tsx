"use client";
import {useState,type ReactNode} from "react";
import type {AuthorizedFetch} from "@/lib/crm-office-types";
import {isNasFile,downloadNasFile,saveNasFile,storedDocumentUrl} from "@/lib/crm-nas-client";
export default function CrmStoredDocument({id,authorizedFetch,className,children}:{id:string;authorizedFetch:AuthorizedFetch;className?:string;children:ReactNode}){
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  if(!isNasFile(id))return <a className={className} href={storedDocumentUrl(id)} target="_blank" rel="noreferrer">{children}</a>;
  return <span><button type="button" className={className} disabled={busy} onClick={async()=>{setBusy(true);setError("");try{saveNasFile(await downloadNasFile(authorizedFetch,id));}catch(e){setError(e instanceof Error?e.message:"Erro ao abrir documento.");}finally{setBusy(false);}}}>{busy?"A abrir…":children}</button>{error&&<span role="alert" className="block text-xs text-red-700">{error}</span>}</span>;
}
