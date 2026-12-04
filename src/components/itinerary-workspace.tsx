"use client";

import { Suspense, useEffect, useState } from "react";
import { useClient } from "sanity";
import { useSearchParams } from "next/navigation";
import { studioFetch } from "@/sanity/studio-fetch";
import { ItineraryPdfReview } from "@/sanity/actions/ItineraryPdfReview";
import { itineraryTarget, type ItineraryTarget } from "@/lib/itinerary-workspace";

type Context = { title: string; notes?: string; source?: string; canPrepare?: boolean };

function WorkspacePage() {
    const search = useSearchParams().toString();
    const target = itineraryTarget(search);
    if (!target) return <div className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-slate-400/30 p-6">
        <h1 className="text-2xl font-bold">Roteiros</h1>
        <p>Abre uma viagem no CRM ou um documento de roteiro para continuar a sua edição.</p>
        <div className="flex flex-wrap gap-4"><a className="underline" href="/admin/crm">Abrir CRM</a>
            <a className="underline" href="/admin/structure/roteiro">Abrir documentos de roteiro</a></div>
    </div>;
    return <EditorArea key={target.type + ":" + target.id} target={target}/>;
}

function EditorArea({ target }: {target: ItineraryTarget}) {
    const client = useClient({apiVersion:"2024-01-18"});
    const [context, setContext] = useState<Context | null>(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const [dirty, setDirty] = useState(false);
    const {type, id} = target;
    const back = type === "trip"
        ? "/admin/crm?" + new URLSearchParams({tf_action:"trip",tf_id:id,tf_tab:"communications"})
        : "/admin/structure/roteiro;" + encodeURIComponent(id);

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

    async function prepareSource() {
        const response = await studioFetch(client, "/api/crm/reservation-flow", {
            method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({action:"prepare",trip_id:id}),
        });
        const result = await response.json();
        if (!response.ok || typeof result.key !== "string") throw new Error(result.error || "Não foi possível preparar a origem da viagem.");
        return result.key as string;
    }

    return <div className="mx-auto max-w-[94rem] space-y-4">
        <a href={back} className="inline-flex min-h-9 items-center text-sm font-semibold underline underline-offset-4" onClick={event => {
            if (dirty && !window.confirm("Sair sem guardar as alterações a este roteiro?")) event.preventDefault();
        }}>← {type === "trip" ? "Voltar à viagem" : "Voltar ao documento"}</a>
        {context ? <ItineraryPdfReview id={type === "trip" ? "crm-"+id : id} title={context.title}
            source={context.source} notes={context.notes ?? ""}
            tripId={type === "trip" ? id : undefined} onDirty={setDirty}
            prepareSource={context.canPrepare ? prepareSource : undefined}
            noSourceMessage={type === "trip" ? "Para gerar um primeiro rascunho, a viagem tem de estar ativa e ter um pagamento registado." : undefined}/>
            : error ? <div role="alert" className="space-y-3"><p>{error}</p><button type="button" className="rounded-lg border px-3 py-2" onClick={() => {setError("");setAttempt(v=>v+1);}}>Tentar novamente</button></div>
            : <p role="status">A abrir o roteiro…</p>}
    </div>;
}

export default function ItineraryWorkspace() {
    return <main className="h-full overflow-y-auto p-4 sm:p-6">
        <Suspense fallback={<p role="status">A abrir os roteiros…</p>}><WorkspacePage/></Suspense>
    </main>;
}
