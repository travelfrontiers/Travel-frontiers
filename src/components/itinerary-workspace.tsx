"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useClient } from "sanity";
import { useRouter, useSearchParams } from "next/navigation";
import { studioFetch } from "@/sanity/studio-fetch";
import { ItinerarySourceUpload } from "@/components/itinerary-source-upload";
import { ItineraryPdfReview } from "@/sanity/actions/ItineraryPdfReview";
import { itineraryTarget, itineraryWorkspaceUrl, prepareStandaloneItinerary, standaloneDocuments, type ItineraryTarget } from "@/lib/itinerary-workspace";

import type { ItineraryFacts } from "@/lib/crm-itinerary-facts";

type Context = { title: string; notes?: string; source?: string; canPrepare?: boolean };

function WorkspacePage() {
    const search = useSearchParams().toString();
    const target = itineraryTarget(search);
    if (!target) return <StandaloneHome/>;
    return <EditorArea key={target.type + ":" + target.id} target={target}/>;
}

function StandaloneHome() {
    const client = useClient({apiVersion:"2024-01-18"});
    const [title,setTitle] = useState("");
    const [notes,setNotes] = useState("");
    const [creating,setCreating] = useState(false);
    const [createError,setCreateError] = useState("");
    const [documents,setDocuments] = useState<ReturnType<typeof standaloneDocuments> | null>(null);
    const [listError,setListError] = useState(false);
    const draftId = useRef<string | null>(null);
    const submitting = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        client.withConfig({useCdn:false,perspective:"raw"}).fetch<
            {_id:string;title?:string;_updatedAt?:string}[]
        >(`*[_type == "roteiro" && !(_id in path("versions.**"))] | order(_updatedAt desc)[0...80]{_id,title,_updatedAt}`,
            {}, {signal:controller.signal}).then(rows=>{
                if(!controller.signal.aborted) setDocuments(standaloneDocuments(rows));
            }).catch(()=>{
                if(!controller.signal.aborted) setListError(true);
            });
        return ()=>controller.abort();
    },[client]);

    async function create(event:FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if(submitting.current) return;
        submitting.current=true;
        setCreating(true);
        setCreateError("");
        try {
            draftId.current??=crypto.randomUUID();
            const itinerary=prepareStandaloneItinerary(draftId.current,title,notes);
            // Create a private Sanity draft only. Do not generate content or create any CRM record.
            await client.createIfNotExists(itinerary,{visibility:"sync"});
            window.location.assign(itineraryWorkspaceUrl({type:"document",id:draftId.current}));
        } catch (reason) {
            setCreateError(reason instanceof Error && reason.name==="TypeError" ? reason.message : "Não foi possível criar o roteiro. Podes tentar novamente.");
            setCreating(false);
            submitting.current=false;
        }
    }

    return <div className="mx-auto max-w-5xl space-y-5">
        <header className="space-y-2"><p className="text-xs font-semibold uppercase tracking-widest opacity-70">Travel Frontiers</p>
            <h1 className="text-3xl font-bold">Roteiros</h1>
            <p className="opacity-80">Cria um roteiro independente ou abre um roteiro ligado a uma viagem no CRM.</p>
        </header>
        <div className="grid items-start gap-5 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-400/30 p-5 sm:p-6">
                <h2 className="text-xl font-bold">Novo roteiro independente</h2>
                <p className="mt-1 text-sm opacity-80">Para uma ideia de viagem, proposta ou plano pessoal. Não precisa de reserva nem de pagamento.</p>
                <form className="mt-5 space-y-4" onSubmit={create}>
                    <label className="block space-y-1 text-sm font-medium"><span>Título</span>
                        <input className="w-full rounded-lg border border-slate-400/45 bg-transparent p-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500"
                            required maxLength={150} value={title} disabled={creating} onChange={event=>setTitle(event.target.value)} placeholder="Ex.: Japão em 12 dias"/>
                    </label>
                    <label className="block space-y-1 text-sm font-medium"><span>Preferências (opcional)</span>
                        <textarea className="w-full rounded-lg border border-slate-400/45 bg-transparent p-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500"
                            rows={3} maxLength={2000} value={notes} disabled={creating} onChange={event=>setNotes(event.target.value)}
                            placeholder="Ex.: ritmo tranquilo, evitar mudanças de hotel"/>
                    </label>
                    <button className="min-h-10 rounded-lg bg-orange-700 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-50"
                        type="submit" disabled={creating || !title.trim()}>{creating ? "A criar…" : "Criar roteiro"}</button>
                    {createError && <p role="alert" className="text-sm">{createError}</p>}
                    <p className="text-xs opacity-70">Cria um rascunho privado. Não usa IA até pedires a extracção ou a geração.</p>
                </form>
            </section>
            <section className="rounded-2xl border border-slate-400/30 p-5 sm:p-6">
                <h2 className="text-xl font-bold">Roteiros recentes</h2>
                {listError ? <p role="status" className="mt-3 text-sm">Não foi possível carregar a lista.</p>
                    : documents===null ? <p role="status" className="mt-3 text-sm">A carregar…</p>
                    : documents.length===0 ? <p className="mt-3 text-sm">Ainda não há roteiros guardados.</p>
                    : <ul className="mt-3 divide-y divide-slate-400/25">
                        {documents.map(doc=><li key={doc.id}><a className="block py-2.5 font-medium underline underline-offset-4"
                            href={itineraryWorkspaceUrl({type:"document",id:doc.id})}>{doc.title}</a></li>)}
                    </ul>}
                <div className="mt-4 flex flex-wrap gap-3 text-sm underline">
                    <Link prefetch={false} href="/admin/structure/roteiro">Todos os documentos</Link>
                    <Link prefetch={false} href="/admin/crm">Abrir CRM</Link>
                </div>
            </section>
        </div>
    </div>;
}

function EditorArea({ target }: {target: ItineraryTarget}) {
    const router = useRouter();
    const client = useClient({apiVersion:"2024-01-18"});
    const [context, setContext] = useState<Context | null>(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const [dirty, setDirty] = useState(false);
    const {type, id} = target;
    const back = type === "trip"
        ? "/admin/crm?" + new URLSearchParams({tf_action:"trip",tf_id:id,tf_tab:"communications"})
        : "/admin/roteiros";

    useEffect(() => {
        const controller = new AbortController();
        async function open() {
            try {
                if (type === "trip") {
                    const response = await studioFetch(client, "/api/crm/reservation-flow?" + new URLSearchParams({trip_id:id}), {signal:controller.signal});
                    const result = await response.json();
                    if (!response.ok) throw new Error(result.error || "Não foi possível abrir a viagem.");
                    if (!controller.signal.aborted) setContext({title:result.trip.title,canPrepare:result.trip.canPrepare});
                } else {
                    const result = await client.withConfig({useCdn:false,perspective:"raw"}).fetch<{
                        title?: string; notes?: string; privateSource?: string;
                    } | null>(`coalesce(*[_type == "roteiro" && _id == $draft][0]{title, notes, privateSource}, *[_type == "roteiro" && _id == $id][0]{title, notes, privateSource})`, {id,draft:"drafts."+id}, {signal:controller.signal});
                    if (!result) throw new Error("Não foi possível encontrar este roteiro.");
                    if (!controller.signal.aborted) setContext({title:result.title?.trim() || "Roteiro",notes:result.notes,source:result.privateSource});
                }
            } catch (reason) {
                if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Não foi possível abrir o roteiro.");
            }
        }
        void open();
        return () => controller.abort();
    }, [client, id, type, attempt]);

    async function importCrmFacts(): Promise<ItineraryFacts> {
        const response = await studioFetch(client, "/api/crm/reservation-flow", {
            method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({action:"itinerary-facts",trip_id:id}),
        });
        const result = await response.json();
        if (!response.ok || !result.facts) throw new Error(result.error || "Não foi possível importar os dados da viagem do CRM.");
        return result.facts as ItineraryFacts;
    }

    return <div className="mx-auto max-w-[94rem] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><a href={back} className="inline-flex min-h-9 items-center text-sm font-semibold underline underline-offset-4" onClick={event => {
            if (dirty && !window.confirm("Sair sem guardar as alterações a este roteiro?")) event.preventDefault();
        }}>← {type === "trip" ? "Voltar à viagem" : "Voltar aos roteiros"}</a>
        {type==="document" && <a className="text-sm underline underline-offset-4" href={"/admin/structure/roteiro;"+encodeURIComponent(id)} target="_blank" rel="noopener noreferrer">Editar título e preferências ↗</a>}</div>
        {context ? <>
            {type === "document" && <ItinerarySourceUpload key={id} documentId={id} source={context.source}
                onAttached={source=>setContext(previous=>previous ? {...previous,source} : null)}/>}
            <ItineraryPdfReview id={type === "trip" ? "crm-"+id : id} title={context.title}
            source={context.source} notes={context.notes ?? ""}
            tripId={type === "trip" ? id : undefined} onDirty={setDirty}
            deletion={{ target, onDeleted: () => router.replace(back) }}
            importCrmFacts={type === "trip" && context.canPrepare ? importCrmFacts : undefined}
            noSourceMessage={type === "trip" ? "Para gerar um primeiro rascunho, a viagem tem de estar ativa e ter um pagamento registado." : undefined}/>
        </>
            : error ? <div role="alert" className="space-y-3"><p>{error}</p><button type="button" className="rounded-lg border px-3 py-2" onClick={() => {setError("");setAttempt(v=>v+1);}}>Tentar novamente</button></div>
            : <p role="status">A abrir o roteiro…</p>}
    </div>;
}

export default function ItineraryWorkspace() {
    return <main className="h-full overflow-y-auto p-4 sm:p-6">
        <Suspense fallback={<p role="status">A abrir os roteiros…</p>}><WorkspacePage/></Suspense>
    </main>;
}
