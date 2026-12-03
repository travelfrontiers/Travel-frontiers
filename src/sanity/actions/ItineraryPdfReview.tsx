import { useCallback, useEffect, useRef, useState } from "react";
import { type SanityClient, useClient } from "sanity";
import { itineraryPhotoLimit } from "@/lib/itinerary-guide";
import type { ItineraryDraft } from "@/lib/itinerary-draft";
import { studioFetch } from "../studio-fetch";

type Props = {
    id: string;
    title: string;
    source?: string;
    notes: string;
    onDirty: (dirty: boolean) => void;
};

const fieldClass = "w-full rounded border border-gray-500/40 bg-transparent p-2";
const buttonClass = "rounded border border-gray-500/40 px-3 py-2 text-sm disabled:opacity-50";
const emptyMeal = { nome: "", porque: "", morada: "", preco: "", maps: "" };

function Field({ label, value, onChange, multiline = false, type = "text" }: {
    label: string; value: string; onChange: (value: string) => void; multiline?: boolean; type?: string;
}) {
    return <label className="block space-y-1 text-sm">
        <span>{label}</span>
        {multiline
            ? <textarea className={fieldClass} value={value} rows={4} onChange={event => onChange(event.target.value)} />
            : <input className={fieldClass} type={type} value={value} onChange={event => onChange(event.target.value)} />}
    </label>;
}

type Operation = "load" | "generate" | "save" | "preview" | "exportWord";
type RequestContext = { client: SanityClient; id: string; title: string; source?: string; notes: string };
const progress: Record<Operation, string> = {
    load: "A procurar um rascunho guardado…",
    generate: "A gerar o rascunho. Pode demorar alguns minutos. Não precisas de clicar novamente.",
    save: "A guardar o rascunho…",
    preview: "A preparar o PDF…",
    exportWord: "A preparar o Word…",
};

function waitForGeneration(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        if (signal.aborted) { reject(signal.reason); return; }
        const abort = () => { clearTimeout(timer); reject(signal.reason); };
        const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
        signal.addEventListener("abort", abort, { once: true });
    });
}

async function generateByBlocks(
    context: RequestContext, signal: AbortSignal, onProgress: (message: string) => void, restart = false,
) {
    const { client, id, source, title, notes } = context;
    const deadline = Date.now() + 12 * 60_000;
    while (Date.now() < deadline) {
        signal.throwIfAborted();
        const response = await studioFetch(client, "/api/generate-itinerary", {
            method: "POST", headers: { "Content-Type": "application/json" }, signal,
            body: JSON.stringify({ operation: "generate", draftId: id, key: source, title, notes, chunked: true, reset: restart }),
        });
        if (response.status === 429 && response.headers.has("Retry-After")) {
            onProgress("A aguardar para retomar o roteiro. O progresso fica guardado.");
            const seconds = Number(response.headers.get("Retry-After")) || 30;
            await waitForGeneration(Math.min(65, Math.max(2, seconds + 1)) * 1000, signal);
            continue;
        }
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Não foi possível gerar o roteiro.");
        restart = false;
        if (response.status !== 202) {
            if (!result.draft) throw new Error("O servidor não devolveu um rascunho.");
            return result.draft as ItineraryDraft;
        }
        const { progress } = result;
        if (!progress || typeof progress.retryMs !== "number") throw new Error("Não foi possível retomar o roteiro.");
        const detail = progress.total > 0 ? ` ${progress.completed} de ${progress.total} dias concluídos.` : "";
        onProgress(progress.status === "retry"
            ? "A aguardar pelo serviço de geração. O progresso fica guardado." + detail
            : progress.status === "facts" ? "A ler as partes do ficheiro de origem." : "A gerar o roteiro por blocos." + detail);
        await waitForGeneration(Math.min(70_000, Math.max(100, progress.retryMs)), signal);
    }
    throw new Error("A geração demorou mais do que o previsto. Volta a abrir o roteiro para retomar o progresso.");
}

async function reviewRequest(context: RequestContext, operation: Operation, signal: AbortSignal, draft?: ItineraryDraft | null) {
    const { client, id, source, title, notes } = context;
    const response = await studioFetch(client, "/api/generate-itinerary", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal,
        body: JSON.stringify({ operation, draftId: id, key: source, title, notes, draft }),
    });
    if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Não foi possível continuar.");
    }
    return response;
}

export function ItineraryPdfReview({ id, title, source, notes, onDirty }: Props) {
    const client = useClient({ apiVersion: "2024-01-18" });
    // The parent keys the dialog by document ID. Auto-open once with the details at the time of the click.
    const [opening] = useState(() => ({ client, id, title, source, notes, onDirty }));
    const active = useRef<AbortController | null>(null);
    const [draft, setDraft] = useState<ItineraryDraft | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [busy, setBusy] = useState<Operation | null>("load");
    const [notice, setNotice] = useState("");
    const [generationStatus, setGenerationStatus] = useState("");
    const [error, setError] = useState("");
    const [section, setSection] = useState("cover");
    const [preview, setPreview] = useState("");
    const safeName = (draft?.itinerary.title || title).replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 80);
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

    const run = useCallback(async (operation: Operation, work: (signal: AbortSignal) => Promise<void>) => {
        if (active.current) return;
        const controller = new AbortController();
        active.current = controller;
        setBusy(operation);
        setGenerationStatus("");
        setError("");
        setNotice("");
        try {
            await work(controller.signal);
        } catch (error) {
            if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Não foi possível continuar.");
        } finally {
            if (active.current === controller) {
                active.current = null;
                if (!controller.signal.aborted) setBusy(null);
            }
        }
    }, []);

    const openReview = useCallback(() => run("load", async signal => {
        const response = await reviewRequest(opening, "load", signal);
        const { draft: saved } = await response.json() as { draft: ItineraryDraft | null };
        if (signal.aborted) return;
        setDraft(saved);
        setLoaded(true);
        if (saved || !opening.source || !opening.title.trim()) return;

        setBusy("generate");
        const generated = await generateByBlocks(opening, signal, setGenerationStatus);
        if (signal.aborted) return;
        setDraft(generated);
        setSection("0");
        opening.onDirty(true);
        setNotice("Rascunho criado. Revê o conteúdo e guarda-o ou exporta-o.");
    }), [opening, run]);

    useEffect(() => {
        // Defer until mount settles so React's development mount/cleanup cycle cannot send two requests.
        let current = true;
        queueMicrotask(() => { if (current) void openReview(); });
        return () => {
            current = false;
            active.current?.abort();
            active.current = null;
        };
    }, [openReview]);

    function operate(operation: Exclude<Operation, "load">, restart = false) {
        return run(operation, async signal => {
            if (operation === "generate") {
                const generated = await generateByBlocks({ client, id, source, title, notes }, signal, setGenerationStatus, restart);
                if (signal.aborted) return;
                setDraft(generated);
                setPreview("");
                setSection("0");
                onDirty(true);
                setNotice("Rascunho criado. Revê o conteúdo e guarda-o ou exporta-o.");
                return;
            }
            const response = await reviewRequest({ client, id, source, title, notes }, operation, signal, draft);
            if (operation === "preview" || operation === "exportWord") {
                const blob = await response.blob();
                if (signal.aborted) return;
                const url = URL.createObjectURL(blob);
                if (operation === "preview") {
                    setPreview(url);
                } else {
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = `Itinerario_${safeName || "Travel_Frontiers"}.docx`;
                    link.click();
                    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
                }
                return;
            }
            const result = await response.json() as { draft: ItineraryDraft };
            if (signal.aborted) return;
            setDraft(result.draft);
            onDirty(false);
            setNotice("Rascunho guardado.");
        });
    }

    function update(value: ItineraryDraft) {
        setDraft(value);
        setPreview("");
        setError("");
        setNotice("");
        onDirty(true);
    }

    const index = Number(section);
    const day = draft?.itinerary.days[index];
    const updateDay = (patch: Partial<NonNullable<typeof day>>) => {
        if (!draft) return;
        update({ ...draft, itinerary: { ...draft.itinerary,
            days: draft.itinerary.days.map((item, i) => i === index ? { ...item, ...patch } : item) } });
    };
    const updatePhoto = (index: number, value: string) => {
        if (!draft) return;
        update({ ...draft, photoQueries: draft.photoQueries.map((query, i) => i === index ? value : query) });
    };
    const lines = (value: string) => value.split("\n");
    return <div className="mx-auto max-w-5xl space-y-4 p-4">
        {error && <p role="alert">{error}</p>}
        <p role="status" aria-live="polite" className={busy || notice ? "text-sm" : "sr-only"}>
            {busy ? (busy === "generate" && generationStatus ? generationStatus : progress[busy]) : notice}
        </p>
        {!loaded && !busy && <button type="button" className={buttonClass} onClick={() => void openReview()}>Tentar abrir novamente</button>}
        {loaded && !draft && !busy && <div className="space-y-3">
            {source && title.trim() ? (
                <button type="button" className={buttonClass} onClick={() => void operate("generate")}>Tentar gerar novamente</button>
            ) : <p>{!source ? "Adiciona o ficheiro de origem ao roteiro para começar." : "Preenche o nome do roteiro para começar."}</p>}
        </div>}
        {draft && <fieldset className="space-y-4" disabled={!!busy}>
            <label className="block space-y-1 text-sm">
                <span>Secção a rever</span>
                <select className={fieldClass} value={section} onChange={event => setSection(event.target.value)}>
                    <option value="cover">Capa e informações práticas</option>
                    <option value="stays">Alojamentos</option>
                    {draft.itinerary.days.map((item, i) => <option key={i} value={i}>Dia {item.number} · {item.title}</option>)}
                </select>
            </label>
            {section === "cover" && <>
                <Field label="Título" value={draft.itinerary.title} onChange={title => update({ ...draft, itinerary: { ...draft.itinerary, title } })} />
                <Field label="Introdução" multiline value={draft.itinerary.introduction} onChange={introduction => update({ ...draft, itinerary: { ...draft.itinerary, introduction } })} />
                <Field label="Destinos (um por linha)" multiline value={draft.itinerary.route.join("\n")} onChange={value => update({ ...draft, itinerary: { ...draft.itinerary, route: lines(value) } })} />
                <Field label="Dicas práticas (uma por linha)" multiline value={draft.itinerary.tips.join("\n")} onChange={value => update({ ...draft, itinerary: { ...draft.itinerary, tips: lines(value) } })} />
                <Field label="Pesquisa da fotografia da capa (local público em inglês)" value={draft.photoQueries[0]} onChange={value => updatePhoto(0, value)} />
            </>}
            {section === "stays" && <>
                {draft.stays.map((stay, i) => <div className="grid gap-2 rounded border border-gray-500/40 p-3 sm:grid-cols-2" key={i}>
                    <Field label="Alojamento" value={stay.nome} onChange={nome => update({ ...draft, stays: draft.stays.map((item, j) => i === j ? { ...item, nome } : item) })} />
                    <div className="grid grid-cols-2 gap-2">
                        {(["entrada", "saida"] as const).map(key => <Field key={key} label={key === "entrada" ? "Entrada" : "Saída"} type="date" value={stay[key]}
                            onChange={value => update({ ...draft, stays: draft.stays.map((item, j) => i === j ? { ...item, [key]: value } : item) })} />)}
                    </div>
                    <button type="button" className={buttonClass + " justify-self-start"} onClick={() => update({ ...draft, stays: draft.stays.filter((_, j) => i !== j) })}>Retirar alojamento</button>
                </div>)}
                <button type="button" className={buttonClass} onClick={() => update({ ...draft, stays: [...draft.stays, { nome: "", entrada: "", saida: "" }] })}>Adicionar alojamento</button>
            </>}
            {day && <>
                <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Título do dia" value={day.title} onChange={title => updateDay({ title })} />
                    <Field label="Base ou percurso" value={day.base} onChange={base => updateDay({ base })} />
                </div>
                <Field label="Destaque" multiline value={day.highlight} onChange={highlight => updateDay({ highlight })} />
                {([["morning", "Manhã"], ["afternoon", "Tarde"], ["evening", "Noite"], ["alternatives", "Alternativas"]] as const).map(([key, label]) =>
                    <Field key={key} label={label + " (uma atividade por linha)"} multiline value={day[key].join("\n")} onChange={value => updateDay({ [key]: lines(value) })} />)}
                <div className="space-y-3 rounded border border-gray-500/40 p-3">
                    <h3 className="font-semibold">Transportes do dia</h3>
                    {(day.transports ?? []).map((segment, i) => <div key={i} className="grid gap-2 rounded border border-gray-500/40 p-3">
                        {([["route", "Transporte e percurso"], ["departure", "Partida (data e hora locais)"],
                            ["arrival", "Chegada (data e hora locais)"], ["tips", "Dicas para este transporte"]] as const).map(([key, label]) =>
                            <Field key={key} label={label} multiline={key === "tips"} value={segment[key]} onChange={value => updateDay({
                                transports: day.transports?.map((item, j) => i === j ? { ...item, [key]: value } : item),
                            })} />)}
                        <button type="button" className={buttonClass + " justify-self-start"} onClick={() => updateDay({
                            transports: day.transports?.filter((_, j) => i !== j),
                        })}>Retirar transporte</button>
                    </div>)}
                    <button type="button" className={buttonClass} disabled={(day.transports?.length ?? 0) >= 12} onClick={() => updateDay({
                        transports: [...day.transports ?? [], { route: "", departure: "", arrival: "", tips: "" }],
                    })}>Adicionar transporte</button>
                </div>
                <Field label="Logística do dia" multiline value={day.logistics} onChange={logistics => updateDay({ logistics })} />
                <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={draft.transitDates.includes(day.date)}
                        onChange={event => update({ ...draft, transitDates: event.target.checked
                            ? [...draft.transitDates, day.date] : draft.transitDates.filter(date => date !== day.date) })} />
                    Marcar como dia de transferência
                </label>
                {([["lunch", "Almoço"], ["snack", "Lanche"], ["dinner", "Jantar"]] as const).map(([key, label]) =>
                    <details className="rounded border border-gray-500/40 p-3" key={key}>
                        <summary className="cursor-pointer">{label}{day[key]?.nome ? " · " + day[key].nome : ""}</summary>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            {([["nome", "Restaurante"], ["porque", "Sugestão"], ["morada", "Morada"], ["preco", "Preço"], ["maps", "Link do Google Maps"]] as const)
                                .map(([field, title]) => <Field key={field} label={title} value={day[key]?.[field] ?? ""}
                                    onChange={value => updateDay({ [key]: { ...(day[key] ?? emptyMeal), [field]: value } })} />)}
                            <button type="button" className={buttonClass + " self-end"} onClick={() => updateDay({ [key]: null })}>Retirar sugestão de {label.toLowerCase()}</button>
                        </div>
                    </details>)}
                <Field label="Pesquisa da fotografia do dia (local público em inglês)" value={draft.photoQueries[index + 1]} onChange={value => updatePhoto(index + 1, value)} />
            </>}
            {(day || section === "cover") && <p className="text-sm">Deixa a pesquisa em branco para omitir a fotografia. As exportações usam até {itineraryPhotoLimit} fotografias distintas do Wikimedia Commons. Confirma o resultado na pré-visualização.</p>}
            <div className="flex flex-wrap gap-2">
                <button type="button" className={buttonClass} onClick={() => void operate("save")}>Guardar rascunho</button>
                <button type="button" className={buttonClass} onClick={() => void operate("preview")}>Pré-visualizar PDF</button>
                <button type="button" className={buttonClass} onClick={() => void operate("exportWord")}>Descarregar Word</button>
                {source && title.trim() && <button type="button" className={buttonClass} onClick={() => {
                    if (window.confirm("Gerar um novo rascunho com as preferências atuais? O rascunho guardado só é substituído se guardares a nova versão.")) {
                        void operate("generate", true);
                    }
                }}>Gerar novo rascunho</button>}
                {preview && <a className={buttonClass} href={preview} download={`Itinerario_${safeName}.pdf`}>Descarregar este PDF</a>}
            </div>
            {preview && <>
                <a className="text-sm underline" href={preview} target="_blank" rel="noreferrer">Abrir a pré-visualização noutro separador</a>
                <iframe className="h-[65vh] w-full rounded border border-gray-500/40" src={preview} title="Pré-visualização do guia de viagem" />
            </>}
        </fieldset>}
    </div>;
}
