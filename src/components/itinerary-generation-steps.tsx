"use client";

import { useEffect, useRef, useState } from "react";
import { useClient } from "sanity";
import { studioFetch } from "@/sanity/studio-fetch";
import { flightRange } from "@/lib/itinerary-guide";
import type { ItineraryDraft } from "@/lib/itinerary-draft";

import type { ItineraryFacts as Facts } from "@/lib/crm-itinerary-facts";
type Operation = "load-facts" | "import-crm" | "extract-facts" | "save-facts" | "render-draft";
const input = "w-full rounded-lg border border-slate-400/45 bg-transparent p-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500";
const button = "min-h-10 rounded-lg border border-slate-400/45 px-3 py-2 text-sm font-medium hover:border-orange-500 disabled:opacity-50";
const blankFacts = ():Facts => ({partida:"",regresso:"",resumo:"",dias_transito:[],alojamentos:[]});
const blankStay = () => ({nome:"",entrada:"",saida:""});
type Progress = {savedDays:number;cursor:string};
type StageResult = {error?:string; code?:string; facts?:Facts; dayProgress?:Progress; draft?:ItineraryDraft};

async function readStage(response:Response, operation:Operation):Promise<StageResult> {
    const result = await response.json().catch(() => null) as StageResult|null;
    if (!response.ok) {
        if (response.status === 429 && result?.code === "provider_quota") {
            const retryAt=(result as {retryAt?:number}).retryAt;
            if(retryAt&&retryAt>Date.now())throw new Error("Limite do Gemini (429). O progresso foi guardado. Volta a tentar a partir de "+new Date(retryAt).toLocaleString("pt-PT",{dateStyle:"short",timeStyle:"short"})+".");
            throw new Error(operation === "render-draft"
                ? "O Gemini atingiu um limite de utilização (429). Os dados e os dias já gerados continuam guardados. Tenta novamente mais tarde."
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

export function ItineraryGenerationSteps({onGoToEditor,languagePicker,id,title,source,notes,importCrmFacts,noSourceMessage,allowGeneration,hasDraft,protectedDraft,onReviewedFacts,outerBusy,onDraft,onFactsDirty,onBusy}:{
    id:string; title:string; source?:string; notes:string; importCrmFacts?:()=>Promise<Facts>; noSourceMessage?:string;
    onGoToEditor:()=>void;
    languagePicker?:React.ReactNode;
    protectedDraft?:boolean; onReviewedFacts?:(value:Facts|null)=>void;
    allowGeneration:boolean; hasDraft:boolean; outerBusy:boolean; onDraft:(draft:ItineraryDraft,fresh:boolean)=>void; onFactsDirty:(dirty:boolean)=>void; onBusy:(busy:boolean)=>void;
}) {
    const client = useClient({apiVersion:"2024-01-18"});
    const [health,setHealth]=useState<ReturnType<typeof import("@/lib/gemini").aiStatus>>();
    const [healthNote,setHealthNote]=useState("");
    async function refreshHealth(){
        setHealthNote("A consultar…");
        try{
            const r=await studioFetch(client,"/api/generate-itinerary",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"ai-status"})});
            if(!r.ok)throw new Error();
            setHealth(await r.json());
            setHealthNote("Atualizado às "+new Date().toLocaleTimeString("pt-PT"));
        }catch{setHealthNote("Não foi possível consultar o estado.");}
    }
    const [facts,setFacts] = useState<Facts|null>(null);
    const [ready,setReady] = useState(false);
    const [attempt,setAttempt] = useState(0);
    const generation = useRef<AbortController|null>(null);
    const stopRequested = useRef(false);
    const [stopping,setStopping] = useState(false);
    const [activeDay,setActiveDay] = useState<number|null>(null);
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
                    body:JSON.stringify({operation:"load-facts",draftId:id,title,notes,batchDays:3,continuous:true}),
                });
                const result = await readStage(response,"load-facts");
                if (!controller.signal.aborted) {
                    setFacts(result.facts??null);
                    onReviewedFacts?.(result.facts??null);
                    setSaved(Boolean(result.facts));
                    setProgress(result.dayProgress??null);
                    setDayByDay(false);
                    setReady(true);
                }
            } catch (reason) {
                if (!controller.signal.aborted) setError(stageError(reason));
            }
        };
        void open();
        return () => {controller.abort();generation.current?.abort();};
    }, [client,id,title,notes,attempt,onReviewedFacts]);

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
        if (locked || generation.current) return;
        const generating = operation === "render-draft";
        const controller = new AbortController();
        const opening = !restart && complete;
        let checkpoint = restart ? null : progress;
        setBusy(operation);
        onBusy(true);
        if (generating) {
            generation.current = controller;
            stopRequested.current = false;
            setGenerationError("");
            setGenerationStatus(opening ? "A abrir o roteiro guardado…" : "");
            if (!opening) setActiveDay((checkpoint?.savedDays ?? 0)+1);
        }
        setStatus("");
        setError("");
        try {
            if (operation === "import-crm" && importCrmFacts) {
                setFactsEdits({...facts,...await importCrmFacts()});
                setStatus("Dados importados do CRM. Revê e guarda antes de gerar. Não foi usado o Gemini.");
                return;
            }
            const key = operation === "extract-facts" ? source : undefined;
            let result:StageResult;
            let waited=false;
            // Each cursor is returned only after the server has saved the corresponding days.
            for (;;) {
                const response = await studioFetch(client,"/api/generate-itinerary",{
                    method:"POST",headers:{"Content-Type":"application/json"},
                    signal: generating ? AbortSignal.any([controller.signal,AbortSignal.timeout(165_000)]) : AbortSignal.timeout(150_000),
                    body:JSON.stringify({operation,draftId:id,title,notes,key,restart:restart && !checkpoint,
                        ...(generating ? {continuous:true,batchDays:dayByDay && !restart ? 1 : 3,continuation:checkpoint?.cursor} : {}),
                        ...(operation==="save-facts"&&facts ? {facts:{...facts,dias_transito:facts.dias_transito.map(d=>d.trim()).filter(Boolean)}} : {})}),
                });
                // Only repeat a request rejected by our own guard before any generation.
                const delay=Number(response.headers.get("Retry-After"));
                if(generating&&!waited&&response.status===429&&delay>0&&delay<=60){
                    waited=true;
                    setGenerationStatus("Pausa do CRM. A geração retoma automaticamente dentro de "+delay+" s.");
                    const resume=Date.now()+delay*1000;
                    while(Date.now()<resume&&!controller.signal.aborted&&!stopRequested.current)
                        await new Promise(resolve=>setTimeout(resolve,Math.min(500,resume-Date.now())));
                    if(controller.signal.aborted||stopRequested.current){setGenerationStatus("Geração interrompida. Podes retomar mais tarde.");return;}
                    setGenerationStatus("");
                    continue;
                }
                waited=false;
                if (generating && response.status===504 && days>1) setDayByDay(true);
                result = await readStage(response,operation);
                if (controller.signal.aborted) return;
                if (!generating) break;
                const current = result.dayProgress;
                const previous = checkpoint?.savedDays ?? 0;
                if (!current?.cursor || !Number.isInteger(current.savedDays) || current.savedDays>days ||
                    (opening ? current.savedDays!==days : current.savedDays<=previous || current.cursor===checkpoint?.cursor) ||
                    Boolean(result.draft)!==(current.savedDays===days) ||
                    (result.draft && result.draft.itinerary.days.length!==days)) {
                    throw new Error("O progresso mudou. Atualiza a página para confirmar os dias guardados.");
                }
                setProgress(current);
                if (result.draft) {
                    setDayByDay(false);
                    onDraft(result.draft,!opening);
                    setGenerationStatus("Roteiro gerado. Revê o resultado e guarda o rascunho quando estiver pronto.");
                    return;
                }
                if (stopRequested.current) {
                    setGenerationStatus("Geração interrompida. Podes retomar a partir do dia "+(current.savedDays+1)+".");
                    return;
                }
                checkpoint=current;
                setActiveDay(current.savedDays+1);
            }
            if (!generating) {
                if (!result.facts) throw new Error("Não foi possível obter os dados guardados.");
                setFacts(result.facts);
                onReviewedFacts?.(result.facts);
                setProgress(null);
                setSaved(true);
                setChanged(false);
                onFactsDirty(false);
                setStatus(operation === "extract-facts" ? "Dados extraídos e guardados. Confirma-os antes de gerar o roteiro." : "Dados revistos guardados. Podes fechar e retomar mais tarde.");
            }
        } catch (reason) {
            if (controller.signal.aborted) return;
            if (generating && days>1 && reason instanceof Error && reason.name==="TimeoutError") setDayByDay(true);
            const message = reason instanceof Error && reason.name === "TimeoutError"
                ? "O navegador atingiu o tempo máximo de espera. Atualiza a página para confirmar os dias guardados."
                : stageError(reason);
            if (generating) {
                setGenerationStatus("");
                setGenerationError(message);
            } else setError(message);
        } finally {
            if (generation.current===controller) {
                generation.current=null;
                setActiveDay(null);
                setStopping(false);
            }
            setBusy(null);
            onBusy(false);
        }
    }

    const days = facts?.partida && facts.regresso ? Math.round((Date.parse(facts.regresso)-Date.parse(facts.partida))/86_400_000)+1 : 0;
    const flightDates=facts&&flightRange(facts);
    const generating = busy==="render-draft";
    const savedDays = progress?.savedDays ?? 0;
    const complete = days>0 && savedDays===days;
    const shownDays = activeDay===null ? savedDays : activeDay-1;
    const canGenerate = !protectedDraft && allowGeneration && saved && !changed && !locked;
    return <details data-jump="preparation" className="space-y-4 rounded-xl border border-slate-400/30 p-4" open={hasDraft ? undefined : true}>
        <summary className="cursor-pointer font-semibold">Dados de origem e opções de geração</summary>
        <p className="text-sm opacity-80">Revê os dados antes de gerar. Podes guardar e voltar mais tarde. A pré-visualização e a exportação do rascunho não usam o Gemini.</p>
        <details data-jump="health" className="space-y-2 rounded-lg border border-slate-400/40 p-3 text-sm" onToggle={e=>{if(e.currentTarget.open)void refreshHealth();}}>
            <summary className="cursor-pointer font-semibold">Estado da IA · Gemini</summary>
            <p>Estimativas desta instância do servidor. Os contadores podem reiniciar e não incluem outros acessos ao projeto.</p>
            {health&&<>
                {!health.configured&&<p>Falta configurar a chave do Gemini.</p>}
                <div className="overflow-auto"><table className="w-full text-left">
                    <thead><tr><th>Modelo</th><th>Minuto</th><th>Dia</th><th>Estado</th></tr></thead>
                    <tbody>{health.models.map(m=><tr key={m.name} className="border-t border-slate-400/25">
                        <td className="py-2">{m.name.replace("gemini-","")}</td><td>{m.minute}/{m.rpm}</td><td>{m.day}/{m.rpd}</td>
                        <td>{m.retryAt?m.reason+" até "+new Date(m.retryAt).toLocaleString("pt-PT",{dateStyle:"short",timeStyle:"short"}):m.reason?m.reason:m.last?"Sucesso às "+new Date(m.last).toLocaleTimeString("pt-PT"):"Sem pedidos concluídos"}</td>
                    </tr>)}</tbody>
                </table></div>
            </>}
            <button type="button" className={button} disabled={healthNote==="A consultar…"} onClick={()=>void refreshHealth()}>Atualizar estado</button> {healthNote}
        </details>
        {!ready && !error && <p role="status">A consultar dados guardados…</p>}
        {error && <StageAlert>{error}</StageAlert>}
        {!ready && error && <button type="button" className={button} onClick={()=>{setError("");setAttempt(v=>v+1);}}>Tentar novamente</button>}
        {status && <p role="status">{status}</p>}
        {ready && <>
            <fieldset className="min-w-0 space-y-3" disabled={locked}>
                <h2 data-jump="facts" className="text-lg font-bold">1. Dados da viagem</h2>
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
                    {flightDates&&<div role="status" className="space-y-2 rounded-lg border border-amber-500 p-3 text-sm">
                        <p>Há voos fora destas datas. A viagem completa vai de {flightDates.partida} a {flightDates.regresso}.</p>
                        <button type="button" className={button} onClick={()=>setFactsEdits({...facts,...flightDates})}>Incluir os dias de voo</button>
                    </div>}
                    <div className="grid gap-3 md:grid-cols-[12rem_1fr]">
                        <label className="space-y-1 text-sm"><span>Ritmo da viagem</span>
                            <select className={input} value={facts.ritmo||"Intensivo"} onChange={event=>setFactsEdits({...facts,ritmo:event.target.value})}>
                                {["Relaxado","Equilibrado","Intensivo","Exploração máxima"].map(p=><option key={p}>{p}</option>)}
                            </select>
                        </label>
                        <label className="space-y-1 text-sm"><span>Visitas obrigatórias · um nome por linha</span>
                            <textarea className={input} rows={2} maxLength={1200} value={facts.obrigatorios??""} onChange={event=>setFactsEdits({...facts,obrigatorios:event.target.value})}/>
                        </label>
                    </div>
                    <label className="block space-y-1 text-sm"><span>Apoio em viagem · contactos e assistência do seguro para o cliente</span>
                        <textarea className={input} rows={2} maxLength={1200} value={facts.apoio??""} onChange={event=>setFactsEdits({...facts,apoio:event.target.value})}/>
                    </label>
                    <label className="block space-y-1 text-sm"><span>Transportes, actividades escolhidas e outros dados da viagem</span>
                        <textarea rows={9} className={input} maxLength={5000} value={facts.resumo} onChange={event=>setFactsEdits({...facts,resumo:event.target.value})}/>
                    </label>
                    <details open className="space-y-3 rounded-lg border border-slate-400/30 p-3">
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
            </fieldset>
            <div className="space-y-3 border-t border-slate-400/30 pt-3">
                <h2 data-jump="generate" className="text-lg font-bold">2. Gerar roteiro</h2>
                {languagePicker}
                {protectedDraft && <p>Há dias protegidos. Podes rever os restantes no editor. Desbloqueia os dias para substituir o roteiro inteiro.</p>}
                {!saved || changed ? <p className="text-sm opacity-80">Guarda primeiro os dados que queres usar.</p> :
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm" role="status">
                            <span>{stopping ? "A terminar o pedido em curso…" : activeDay!==null ? `A gerar o dia ${activeDay} de ${days}…` :
                                complete ? "Roteiro completo" : savedDays ? `Próximo dia a gerar · ${savedDays+1}` : "O progresso é guardado automaticamente."}</span>
                            <span className="tabular-nums">{shownDays} de {days} {days===1 ? "dia guardado" : "dias guardados"}</span>
                        </div>
                        <progress aria-label="Dias guardados" className="block h-2 w-full overflow-hidden rounded-full accent-orange-600" value={shownDays} max={days}/>
                    </div>}
                {activeDay!==null && <p className="text-sm opacity-80">{stopping
                    ? "O CRM vai guardar os dias deste pedido e parar."
                    : "Mantém esta página aberta. Se parares, o CRM termina o pedido em curso e guarda o progresso."}</p>}
                {dayByDay && !generating && !complete && <p className="text-sm">Na próxima tentativa, o CRM vai pedir um dia de cada vez.</p>}
                <div className="flex flex-wrap gap-2">
                    {hasDraft&&complete&&!generating ?
                        <button type="button" className={button+" border-orange-700 bg-orange-700 text-white"} onClick={onGoToEditor}>Ir para o editor</button> :
                    <button type="button" className={button+" border-orange-700 bg-orange-700 text-white"} disabled={!canGenerate}
                        onClick={()=>{
                            if (hasDraft && !window.confirm("Gerar outro roteiro a partir dos dados guardados? O rascunho anterior só será substituído se guardares o novo resultado.")) return;
                            void run("render-draft");
                        }}>{generating ? activeDay===null ? "A abrir…" : "A gerar…" : changed ? "Gerar roteiro" : complete ? "Abrir roteiro gerado" : savedDays ? "Retomar geração" : "Gerar roteiro"}</button>}
                    {activeDay!==null && <button type="button" className={button} disabled={stopping} onClick={()=>{
                        stopRequested.current=true;
                        setStopping(true);
                    }}>{stopping ? "A parar…" : "Parar geração"}</button>}
                    {complete && !changed && !generating && <button type="button" className={button} disabled={!canGenerate} onClick={()=>{
                        if (window.confirm("Começar uma nova geração? Os dias gerados serão substituídos, mas o rascunho guardado não muda.")) void run("render-draft",true);
                    }}>Começar nova geração</button>}
                </div>
                {generationStatus && <p role="status">{generationStatus}</p>}
                {generationError && <StageAlert>{generationError}</StageAlert>}
                {!allowGeneration && <p className="text-sm">{noSourceMessage || "Esta viagem ainda não pode gerar roteiros."}</p>}
                {allowGeneration && outerBusy && <p role="status">Aguarda que a outra operação termine.</p>}
            </div>
        </>}
    </details>;
}
