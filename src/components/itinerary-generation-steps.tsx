"use client";

import { useEffect, useRef, useState } from "react";
import { useClient } from "sanity";
import { studioFetch } from "@/sanity/studio-fetch";
import type { ItineraryDraft } from "@/lib/itinerary-draft";

import type { ItineraryFacts as Facts } from "@/lib/crm-itinerary-facts";
type Operation = "load-facts" | "import-crm" | "extract-facts" | "save-facts" | "render-draft";
const input = "w-full rounded-lg border border-slate-400/45 bg-transparent p-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500";
const button = "min-h-10 rounded-lg border border-slate-400/45 px-3 py-2 text-sm font-medium hover:border-orange-500 disabled:opacity-50";
const blankFacts = ():Facts => ({partida:"",regresso:"",resumo:"",dias_transito:[],alojamentos:[]});
const blankStay = () => ({nome:"",entrada:"",saida:""});
type Progress = {done:number;total:number;partialDays?:number};
type StageResult = {continuation?:string;error?:string; code?:string; facts?:Facts; progress?:Progress; draft?:ItineraryDraft};
const retained = "Os dados e os blocos já guardados não foram apagados.";

async function readStage(response:Response, operation:Operation):Promise<StageResult> {
    const result = await response.json().catch(() => null) as StageResult|null;
    if (!response.ok) {
        if (response.status === 429 && result?.code === "provider_quota") {
            throw new Error(operation === "render-draft"
                ? "O modelo atingiu um limite (429). " + retained + " Tenta novamente mais tarde."
                : "O modelo atingiu um limite (429). Tenta mais tarde ou preenche os dados manualmente.");
        }
        if (typeof result?.error === "string" && result.error.trim()) throw new Error(`${result.error} (HTTP ${response.status})`);
        if ([408, 504].includes(response.status)) throw new Error(`O serviço excedeu o tempo de espera (HTTP ${response.status}). Tenta novamente.`);
        if ([401, 403].includes(response.status)) throw new Error(`Não há acesso a esta operação (HTTP ${response.status}). Atualiza a página e confirma que a sessão está iniciada.`);
        if (response.status === 429) throw new Error("O serviço recebeu demasiados pedidos (HTTP 429). Tenta novamente mais tarde.");
        throw new Error(`O serviço não conseguiu concluir o pedido (HTTP ${response.status}). Tenta novamente.`);
    }
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("O serviço devolveu uma resposta inválida. Tenta novamente.");
    return result;
}

function stageError(reason:unknown) {
    if (reason instanceof TypeError) return "Não foi possível comunicar com o serviço. Verifica a ligação e tenta novamente.";
    return reason instanceof Error ? reason.message : "Não foi possível concluir esta etapa.";
}

function StageAlert({children}:{children:string}) {
    return <p role="alert" className="rounded-lg border border-red-500/60 bg-red-500/10 p-3 font-semibold">{children}</p>;
}

export function ItineraryGenerationSteps({id,title,source,notes,importCrmFacts,noSourceMessage,allowGeneration,hasDraft,outerBusy,onDraft,onFactsDirty,onBusy}:{
    id:string; title:string; source?:string; notes:string; importCrmFacts?:()=>Promise<Facts>; noSourceMessage?:string;
    allowGeneration:boolean; hasDraft:boolean; outerBusy:boolean; onDraft:(draft:ItineraryDraft)=>void; onFactsDirty:(dirty:boolean)=>void; onBusy:(busy:boolean)=>void;
}) {
    const client = useClient({apiVersion:"2024-01-18"});
    const [facts,setFacts] = useState<Facts|null>(null);
    const [ready,setReady] = useState(false);
    const [attempt,setAttempt] = useState(0);
    const generation = useRef<AbortController|null>(null);
    const [dayByDay,setDayByDay] = useState(false);
    const [progress,setProgress] = useState<Progress|null>(null);
    const [saved,setSaved] = useState(false);
    const [changed,setChanged] = useState(false);
    const [busy,setBusy] = useState<Operation|null>(null);
    const [status,setStatus] = useState("");
    const [error,setError] = useState("");
    const [generationError,setGenerationError] = useState("");
    const [generationStatus,setGenerationStatus] = useState("");
    const locked = Boolean(busy || outerBusy);
    const canExtract = allowGeneration && Boolean(source);

    useEffect(() => {
        const controller = new AbortController();
        const open = async () => {
            try {
                const response = await studioFetch(client,"/api/generate-itinerary",{
                    method:"POST", headers:{"Content-Type":"application/json"}, signal:controller.signal,
                    body:JSON.stringify({operation:"load-facts",draftId:id,title,notes,batchDays:3}),
                });
                const result = await readStage(response,"load-facts");
                if (!controller.signal.aborted) {
                    setFacts(result.facts??null);
                    setSaved(Boolean(result.facts));
                    setProgress(result.progress??null);
                    setDayByDay(false);
                    setReady(true);
                }
            } catch (reason) {
                if (!controller.signal.aborted) setError(stageError(reason));
            }
        };
        void open();
        return () => {controller.abort();generation.current?.abort();};
    }, [client,id,title,notes,attempt]);

    function setFactsEdits(next:Facts) {
        setDayByDay(false);
        setFacts(next);
        setChanged(true);
        onFactsDirty(true);
        setStatus("");
        setError("");
        setGenerationStatus("");
        setGenerationError("");
    }

    async function run(operation:Exclude<Operation,"load-facts">, restart = false) {
        if (locked) return;
        const generating = operation === "render-draft";
        const controller = new AbortController();
        if (generating) generation.current = controller;
        const block = blocks ? (restart ? 1 : Math.min((progress?.done ?? 0)+1,blocks)) : 0;
        const opening = !restart && complete;
        const label = opening ? "Abrir roteiro gerado" : block ? `Bloco ${block} de ${blocks}` : "Gerar roteiro";
        setBusy(operation);
        onBusy(true);
        if (generating) {
            setGenerationError("");
            setGenerationStatus(opening ? "A abrir o roteiro guardado…" : block ? `A gerar o bloco ${block} de ${blocks}…` : "A gerar o roteiro…");
        }
        setStatus("");
        setError("");
        try {
            if (operation === "import-crm" && importCrmFacts) {
                setFactsEdits(await importCrmFacts());
                setStatus("Dados importados do CRM. Revê e guarda antes de gerar. Não foi usado o Gemini.");
                return;
            }
            const key = operation === "extract-facts" ? source : undefined;
            let continuation:string|undefined;
            let partialDays = restart ? 0 : progress?.partialDays ?? 0;
            let result:StageResult;
            // Each request saves a consecutive part. Stop at the first error or block boundary.
            for (;;) {
                const response = await studioFetch(client,"/api/generate-itinerary",{
                    method:"POST",headers:{"Content-Type":"application/json"},
                    signal: generating ? AbortSignal.any([controller.signal,AbortSignal.timeout(165_000)]) : AbortSignal.timeout(150_000),
                    body:JSON.stringify({operation,draftId:id,title,notes,key,restart:restart && !continuation,
                        ...(generating ? {batchDays:dayByDay && !restart ? 1 : 3,continuation} : {}),
                        ...(operation==="save-facts"&&facts ? {facts:{...facts,dias_transito:facts.dias_transito.map(d=>d.trim()).filter(Boolean)}} : {})}),
                });
                if (generating && response.status===504 && days>3) setDayByDay(true);
                result = await readStage(response,operation);
                if (controller.signal.aborted) return;
                if (!generating || !result.continuation) break;
                const current = result.progress;
                if (!current?.partialDays || current.partialDays<=partialDays || current.partialDays>=6 ||
                    current.done !== (restart ? 0 : progress?.done ?? 0) || result.draft) {
                    throw new Error("O progresso mudou. Atualiza a página para confirmar os dias guardados.");
                }
                partialDays=current.partialDays;
                continuation=result.continuation;
                setProgress(current);
                setGenerationStatus(`Bloco ${current.done+1} de ${current.total} · ${current.done*6+partialDays} de ${days} dias guardados. A continuar…`);
            }
            if (operation === "render-draft") {
                setDayByDay(false);
                if (result.progress) setProgress(result.progress);
                if (result.draft) {
                    onDraft(result.draft);
                    setGenerationStatus("Roteiro gerado. Revê o resultado e guarda o rascunho quando estiver pronto.");
                } else if (result.progress?.done && result.progress.done < result.progress.total) {
                    setGenerationStatus(`Bloco ${result.progress.done} de ${result.progress.total} guardado. Podes fechar e retomar mais tarde.`);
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
            if (controller.signal.aborted) return;
            if (generating && days>3 && reason instanceof Error && reason.name==="TimeoutError") setDayByDay(true);
            const message = reason instanceof Error && reason.name === "TimeoutError"
                ? "O navegador atingiu o tempo máximo de espera. Podes atualizar a página para confirmar se o bloco ficou guardado."
                : stageError(reason);
            if (generating) {
                setGenerationStatus("");
                setGenerationError(`${label}: ${message}`);
            } else setError(message);
        } finally {
            if (generating && generation.current===controller) generation.current=null;
            setBusy(null);
            onBusy(false);
        }
    }

    const days = facts?.partida && facts.regresso ? Math.round((Date.parse(facts.regresso)-Date.parse(facts.partida))/86_400_000)+1 : 0;
    const blocks = days > 6 && days <= 24 ? Math.ceil(days/6) : 0;
    const generatingBlock = busy==="render-draft";
    const complete = Boolean(progress && progress.done===progress.total);
    return <details className="space-y-4 rounded-xl border border-slate-400/30 p-4" open={hasDraft ? undefined : true}>
        <summary className="cursor-pointer font-semibold">Preparar e gerar roteiro</summary>
        <p className="text-sm opacity-80">Revê os dados antes de gerar. Podes guardar e voltar mais tarde. A pré-visualização e a exportação do rascunho não usam o Gemini.</p>
        {!ready && !error && <p role="status">A consultar dados guardados…</p>}
        {error && <StageAlert>{error}</StageAlert>}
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
                {progress?.partialDays && !changed && !generatingBlock && <p role="status" className="text-sm">
                    {progress.done*6+progress.partialDays} de {days} dias guardados. Podes retomar o bloco em curso.
                </p>}
                {dayByDay && !generatingBlock && <p className="text-sm">Na próxima tentativa, o CRM vai pedir um dia de cada vez até concluir este bloco.</p>}
                <button type="button" className={button+" border-orange-700 bg-orange-700 text-white"} disabled={!allowGeneration || !saved || changed}
                    onClick={()=>{
                        if (hasDraft && !progress?.done && !progress?.partialDays && !window.confirm("Gerar outro roteiro a partir dos dados guardados? O rascunho anterior só será substituído se guardares o novo resultado.")) return;
                        void run("render-draft");
                    }}>{busy==="render-draft" ? "A gerar…" : complete ? "Abrir roteiro gerado" : progress?.partialDays ? "Retomar bloco" : progress?.done ? "Gerar bloco seguinte" : blocks ? "Gerar primeiro bloco" : "Gerar roteiro"}</button>
                {complete && <button type="button" className={button} disabled={!allowGeneration || !saved || changed} onClick={()=>{
                    if (window.confirm("Começar uma nova geração? Os blocos anteriores serão substituídos, mas o rascunho guardado não muda.")) void run("render-draft",true);
                }}>Começar nova geração</button>}
                {generationStatus && <p role="status">{generationStatus}</p>}
                {generationError && <StageAlert>{generationError}</StageAlert>}
                {!allowGeneration && <p className="text-sm">{noSourceMessage || "Esta viagem ainda não pode gerar roteiros."}</p>}
                {allowGeneration && outerBusy && <p role="status">Aguarda que a outra operação termine.</p>}
            </div>
        </fieldset>}
    </details>;
}
