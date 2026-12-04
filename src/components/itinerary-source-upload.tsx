"use client";

import { useId, useRef, useState } from "react";
import { useClient } from "sanity";
import { attachItinerarySource, itinerarySourceFormat, uploadItinerarySource } from "@/lib/itinerary-source-upload";

export function ItinerarySourceUpload({documentId,source,onAttached}:{documentId:string;source?:string;onAttached:(key:string)=>void}) {
    const client = useClient({apiVersion:"2024-01-18"});
    const inputId = useId();
    const [file,setFile] = useState<File|null>(null);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [savedName,setSavedName] = useState("");
    const inFlight = useRef(false);
    const pending = useRef<{file:File;key:string}|null>(null);

    async function attach() {
        if (!file || inFlight.current) return;
        inFlight.current=true;
        setBusy(true);
        setError("");
        try {
            if (pending.current?.file!==file) {
                pending.current={file,...await uploadItinerarySource(client,file)};
            }
            await attachItinerarySource(client,documentId,pending.current.key,source);
            onAttached(pending.current.key);
            setSavedName(file.name);
            setFile(null);
            pending.current=null;
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Não foi possível anexar o ficheiro.");
        } finally {
            inFlight.current=false;
            setBusy(false);
        }
    }

    return <section className="space-y-3 rounded-xl border border-slate-400/30 p-4" aria-labelledby={inputId+"-title"}>
        <h2 id={inputId+"-title"} className="font-semibold">Ficheiro de origem</h2>
        <p className="text-sm opacity-80">Anexa um PDF, DOCX ou TXT até 4 MB. O ficheiro fica privado. O Gemini só é chamado se escolheres «Extrair dados».</p>
        <div className="flex flex-wrap items-center gap-3">
            <label htmlFor={inputId} className="cursor-pointer rounded-lg border border-slate-400/45 px-3 py-2 text-sm font-medium hover:border-orange-500 focus-within:ring-2 focus-within:ring-orange-500">
                {source ? "Escolher outro ficheiro" : "Escolher ficheiro"}
                <input id={inputId} type="file" accept=".pdf,.docx,.txt" disabled={busy} className="sr-only" onChange={event=>{
                    const selection=event.target.files?.[0];
                    event.target.value="";
                    if (!selection) return;
                    setError("");
                    setFile(null);
                    pending.current=null;
                    try { itinerarySourceFormat(selection); setFile(selection); }
                    catch (reason) { setError(reason instanceof Error ? reason.message : "Ficheiro inválido."); }
                }}/>
            </label>
            {file && <><span className="max-w-full break-all text-sm">{file.name}</span>
                <button type="button" className="min-h-10 rounded-lg bg-orange-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={()=>void attach()}>
                    {busy ? "A guardar…" : source ? "Substituir ficheiro de origem" : "Anexar ficheiro"}
                </button></>}
        </div>
        {error && <p role="alert" className="text-sm">{error}</p>}
        {source && <p role="status" className="text-sm">{savedName ? "Ficheiro anexado: " + savedName + ". Já podes extrair os dados." : "Ficheiro de origem anexado."}</p>}
    </section>;
}
