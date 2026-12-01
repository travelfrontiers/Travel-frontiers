"use client";
import {useState} from "react";
import {testNasConnection} from "@/lib/crm-nas-client";
import type {AuthorizedFetch} from "@/lib/crm-office-types";
export default function CrmNasTest({authorizedFetch}:{authorizedFetch:AuthorizedFetch}){
const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[failed,setFailed]=useState(false);
return <div className="mt-2 flex flex-wrap items-center gap-2 text-sm"><button type="button" className="rounded-full border border-slate-300 px-3 py-2" disabled={busy} onClick={async()=>{setBusy(true);setFailed(false);setMessage("");try{setMessage(await testNasConnection(authorizedFetch));}catch(e){setFailed(true);setMessage(e instanceof Error?e.message:"Erro no teste do NAS.");}finally{setBusy(false);}}}>{busy?"A testar NAS…":"Testar ligação NAS"}</button>{message&&<span role={failed?"alert":"status"} className={failed?"text-red-700":"text-emerald-700"}>{message}</span>}</div>;
}
