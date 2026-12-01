"use client";
import {useState,type ReactNode} from "react";
import type {AuthorizedFetch} from "@/lib/crm-office-types";
import {isNasFile,downloadNasFile,saveNasFile,storedDocumentUrl,resolveLegacyNasId} from "@/lib/crm-nas-client";
export default function CrmStoredDocument({id,authorizedFetch,className,children,resolveLegacy=false,legacyUrl}:{id:string;authorizedFetch:AuthorizedFetch;className?:string;children:ReactNode;resolveLegacy?:boolean;legacyUrl?:string}){
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  if(!isNasFile(id)&&!resolveLegacy)return <a className={className} href={storedDocumentUrl(id)} target="_blank" rel="noreferrer">{children}</a>;
  return <span><button type="button" className={className} disabled={busy} onClick={async()=>{setBusy(true);setError("");try{const resolved=isNasFile(id)?id:await resolveLegacyNasId(authorizedFetch,id);if(resolved)saveNasFile(await downloadNasFile(authorizedFetch,resolved));else window.location.assign(legacyUrl||storedDocumentUrl(id));}catch(e){setError(e instanceof Error?e.message:"Erro ao abrir documento.");}finally{setBusy(false);}}}>{busy?"A abrir…":children}</button>{error&&<span role="alert" className="block text-xs text-red-700">{error}</span>}</span>;
}
