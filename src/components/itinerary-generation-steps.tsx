"use client";

import { useEffect, useState } from "react";
import { useClient } from "sanity";
import { studioFetch } from "@/sanity/studio-fetch";
import type { ItineraryDraft } from "@/lib/itinerary-draft";

import type { ItineraryFacts as Facts } from "@/lib/crm-itinerary-facts";
type Operation = "load-facts" | "import-crm" | "extract-facts" | "save-facts" | "render-draft";
const input = "w-full rounded-lg border border-slate-400/45 bg-transparent p-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500";
const button = "min-h-10 rounded-lg border border-slate-400/45 px-3 py-2 text-sm font-medium hover:border-orange-500 disabled:opacity-50";
const blankFacts = ():Facts => ({partida:"",regresso:"",resumo:"",dias_transito:[],alojamentos:[]});
const blankStay = () => ({nome:"",entrada:"",saida:""});

export function ItineraryGenerationSteps({id,title,source,notes,importCrmFacts,noSourceMessage,allowGeneration,hasDraft,outerBusy,onDraft,onFactsDirty,onBusy}:{
    id:string; title:string; source?:string; notes:string; importCrmFacts?:()=>Promise<Facts>; noSourceMessage?:string;
    allowGeneration:boolean; hasDraft:boolean; outerBusy:boolean; onDraft:(draft:ItineraryDraft)=>void; onFactsDirty:(dirty:boolean)=>void; onBusy:(busy:boolean)=>void;
}) {
    const client = useClient({apiVersion:"2024-01-18"});
    const [facts,setFacts] = useState<Facts|null>(null);
    const [ready,setReady] = useState(false);
    const [attempt,setAttempt] = useState(0);
    const [progress,setProgress] = useState<{done:number;total:number}|null>(null);
    const [saved,setSaved] = useState(false);
    const [changed,setChanged] = useState(false);
    const [busy,setBusy] = useState<Operation|null>(null);
    const [status,setStatus] = useState("");
    const [error,setError] = useState("");
    const locked = Boolean(busy || outerBusy);
    const canExtract = allowGeneration && Boolean(source);

    useEffect(() => {
        const controller = new AbortController();
        const open = async () => {
            try {
                const response = await studioFetch(client,"/api/generate-itinerary",{
                    method:"POST", headers:{"Content-Type":"application/json"}, signal:controller.signal,
                    body:JSON.stringify({operation:"load-facts",draftId:id,title,notes}),
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || "Não foi possível consultar os dados de origem.");
                if (!controller.signal.aborted) {
                    setFacts(result.facts??null);
                    setSaved(Boolean(result.facts));
                    setProgress(result.progress??null);
                    setReady(true);
                }
            } catch (reason) {
                if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Não foi possível consultar os dados de origem.");
            }
        };
        void open();
        return () => controller.abort();
    }, [client,id,title,notes,attempt]);

    function setFactsEdits(next:Facts) {
        setFacts(next);
        setChanged(true);
        onFactsDirty(true);
        setStatus("");
        setError("");
    }

    async function run(operation:Exclude<Operation,"load-facts">, restart = false) {
        if (locked) return;
        setBusy(operation);
        onBusy(true);
        setStatus("");
        setError("");
        try {
            if (operation === "import-crm" && importCrmFacts) {
                setFactsEdits(await importCrmFacts());
                setStatus("Dados importados do CRM. Revê e guarda antes de gerar. Não foi usado o Gemini.");
                return;
            }
            const key = operation === "extract-facts" ? source : undefined;
            const response = await studioFetch(client,"/api/generate-itinerary",{
                method:"POST",headers:{"Content-Type":"application/json"},
                body:JSON.stringify({operation,draftId:id,title,notes,key,restart,...(operation==="save-facts"&&facts ? {facts:{...facts,dias_transito:facts.dias_transito.map(d=>d.trim()).filter(Boolean)}} : {})}),
            });
            const result = await response.json();
            if (!response.ok) {
                if (response.status === 429 && result.code==="provider_quota") throw new Error(operation === "render-draft"
                    ? "O modelo atingiu um limite. Os dados revistos estão guardados; podes voltar mais tarde e carregar só em Gerar roteiro."
                    : "O modelo de extracção atingiu um limite. Tenta mais tarde ou preenche os dados manualmente.");
                throw new Error(result.error || "Não foi possível concluir esta etapa.");
            }
            if (operation === "render-draft") {
                if (result.progress) setProgress(result.progress);
                if (result.draft) {
                    onDraft(result.draft);
                    setStatus("Roteiro gerado. Revê o resultado e guarda o rascunho quando estiver pronto.");
                } else if (result.progress?.done && result.progress.done < result.progress.total) {
                    setStatus(`Bloco ${result.progress.done} de ${result.progress.total} guardado. Podes fechar e retomar mais tarde.`);
                } else throw new Error("A geração não devolveu o resultado esperado.");
            } else {
                if (!result.facts) throw new Error("Não foi possível obter os dados guardados.");
                setFacts(result.facts);
                setProgress(null);
                setSaved(true);
                setChanged(false);
                onFactsDirty(false);
                setStatus(operation === "extract-facts" ? "Dados extraídos e guardados. Confirma-os antes de gerar o roteiro." : "Dados revistos guardados. Podes fechar e retomar mais tarde.");
            }
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Não foi possível concluir esta etapa.");
        } finally {
            setBusy(null);
            onBusy(false);
        }
    }

    const days = facts?.partida && facts.regresso ? Math.round((Date.parse(facts.regresso)-Date.parse(facts.partida))/86_400_000)+1 : 0;
    const blocks = days > 6 && days <= 24 ? Math.ceil(days/6) : 0;
    const complete = Boolean(progress && progress.done===progress.total);
    return <details className="space-y-4 rounded-xl border border-slate-400/30 p-4" open={hasDraft ? undefined : true}>
        <summary className="cursor-pointer font-semibold">Preparar e gerar roteiro</summary>
        <p className="text-sm opacity-80">Revê os dados antes de gerar. Podes guardar e voltar mais tarde. A pré-visualização e a exportação do rascunho não usam o Gemini.</p>
        {!ready && !error && <p role="status">A consultar dados guardados…</p>}
        {error && <p role="alert" className="font-medium">{error}</p>}
        {!ready && error && <button type="button" className={button} onClick={()=>{setError("");setAttempt(v=>v+1);}}>Tentar novamente</button>}
        {status && <p role="status">{status}</p>}
        {ready && <fieldset className="min-w-0 space-y-3" disabled={locked}>
            <h2 className="text-lg font-bold">1. Dados da viagem</h2>
            <div className="flex flex-wrap gap-2">
                {importCrmFacts && <button type="button" className={button} onClick={()=>{
                    if (facts && !window.confirm("Importar novamente vai substituir os dados que estás a rever. Os dados guardados e o rascunho não mudam até guardares. Continuar?")) return;
                    void run("import-crm");
                }}>{busy==="import-crm" ? "A importar…" : facts ? "Voltar a importar do CRM" : "Importar dados do CRM"}</button>}
                {canExtract && <button type="button" className={button} onClick={()=>{
                    if (facts && !window.confirm("Extrair novamente vai substituir os dados da etapa 1. O roteiro já guardado não será alterado. Continuar?")) return;
                    void run("extract-facts");
                }}>{busy==="extract-facts" ? "A extrair…" : facts ? "Extrair de novo" : "Extrair dados"}</button>}
                {!facts && allowGeneration && <button type="button" className={button} onClick={()=>setFactsEdits(blankFacts())}>Preencher manualmente</button>}
            </div>
            {importCrmFacts && <p className="text-sm opacity-80">Usa os dados registados na viagem. Não precisas de anexar um voucher.</p>}
            {!canExtract && !importCrmFacts && <p className="text-sm opacity-80">{noSourceMessage || "Não há um ficheiro de origem. Podes preencher os dados manualmente."}</p>}
            {facts && <>
                <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-sm"><span>Partida</span><input type="date" className={input} value={facts.partida} onChange={event=>setFactsEdits({...facts,partida:event.target.value})}/></label>
                    <label className="space-y-1 text-sm"><span>Regresso</span><input type="date" className={input} value={facts.regresso} onChange={event=>setFactsEdits({...facts,regresso:event.target.value})}/></label>
                </div>
                <label className="block space-y-1 text-sm"><span>Transportes, actividades escolhidas e outros dados da viagem</span>
                    <textarea rows={9} className={input} maxLength={5000} value={facts.resumo} onChange={event=>setFactsEdits({...facts,resumo:event.target.value})}/>
                </label>
                <details className="space-y-3 rounded-lg border border-slate-400/30 p-3">
                    <summary className="cursor-pointer font-medium">Alojamentos e dias de trânsito</summary>
                    <label className="block space-y-1 text-sm"><span>Dias de trânsito (AAAA-MM-DD, uma data por linha)</span>
                        <textarea rows={3} className={input} value={facts.dias_transito.join("\n")} onChange={event=>setFactsEdits({...facts,dias_transito:event.target.value.split("\n")})}/>
                    </label>
                    {facts.alojamentos.map((stay,index)=><div key={index} className="grid items-end gap-2 border-t border-slate-400/30 pt-3 sm:grid-cols-2 xl:grid-cols-[minmax(12rem,2fr)_1fr_1fr_auto]">
                        {(["nome","entrada","saida"] as const).map(field=><label key={field} className="space-y-1 text-sm"><span>{field==="nome"?"Alojamento":field==="entrada"?"Entrada":"Saída"}</span>
                            <input className={input} type={field==="nome"?"text":"date"} maxLength={field==="nome"?200:undefined} value={stay[field]} onChange={event=>setFactsEdits({...facts,alojamentos:facts.alojamentos.map((item,i)=>i===index?{...item,[field]:event.target.value}:item)})}/>
                        </label>)}
                        <button type="button" className={button} onClick={()=>setFactsEdits({...facts,alojamentos:facts.alojamentos.filter((_,i)=>i!==index)})}>Retirar</button>
                    </div>)}
                    <button type="button" className={button} disabled={facts.alojamentos.length>=24} onClick={()=>setFactsEdits({...facts,alojamentos:[...facts.alojamentos,blankStay()]})}>Adicionar alojamento</button>
                </details>
                <div className="flex flex-wrap items-center gap-3">
                    <button type="button" className={button} disabled={!changed || !facts.resumo.trim()} onClick={()=>void run("save-facts")}>{busy==="save-facts" ? "A guardar…" : "Guardar dados revistos"}</button>
                    <span className="text-sm opacity-75">{changed ? "Alterações por guardar" : saved ? "Dados guardados" : ""}</span>
                </div>
            </>}
            <div className="space-y-2 border-t border-slate-400/30 pt-3">
                <h2 className="text-lg font-bold">2. Gerar roteiro</h2>
                <p className="text-sm opacity-80">{!saved || changed ? "Guarda primeiro os dados que queres usar." : blocks ? `O roteiro é gerado em ${blocks} blocos; cada clique gera um bloco e guarda-o. ${progress ? `${progress.done}/${progress.total} guardados.` : ""}` : "O modelo usa os dados guardados sem repetir a extracção."}</p>
                <button type="button" className={button+" border-orange-700 bg-orange-700 text-white"} disabled={!allowGeneration || !saved || changed}
                    onClick={()=>{
                        if (hasDraft && !progress?.done && !window.confirm("Gerar outro roteiro a partir dos dados guardados? O rascunho anterior só será substituído se guardares o novo resultado.")) return;
                        void run("render-draft");
                    }}>{busy==="render-draft" ? "A gerar…" : complete ? "Abrir roteiro gerado" : progress?.done ? "Gerar bloco seguinte" : blocks ? "Gerar primeiro bloco" : "Gerar roteiro"}</button>
                {complete && <button type="button" className={button} disabled={!allowGeneration || !saved || changed} onClick={()=>{
                    if (window.confirm("Começar uma nova geração? Os blocos anteriores serão substituídos, mas o rascunho guardado não muda.")) void run("render-draft",true);
                }}>Começar nova geração</button>}
            </div>
        </fieldset>}
    </details>;
}
