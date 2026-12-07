"use client";

import { useEffect, useState } from "react";
import type { AuthorizedFetch } from "@/lib/crm-office-types";

type Reply = { id: string; sender: string; subject: string; body: string; occurred_at: string; attachments: { filename: string }[] };
type Summary = { sentAt: string | null; replies: Reply[] };
type Phase = "loading" | "checking" | "done" | "error";
const format = (date: string) => new Date(date).toLocaleString("pt-PT", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Lisbon" });

export default function CrmPrecontractReplies({ id, authorizedFetch, auto, revision, onOpen }: {
  id: string; authorizedFetch: AuthorizedFetch; auto: boolean; revision: boolean | undefined; onOpen: () => void;
}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    async function run() {
      const read = async (response: Response) => {
        if (!response.ok) throw new Error("email_sync_failed");
        return await response.json() as Summary;
      };
      setPhase("loading");
      try {
        const query = new URLSearchParams({ scope: "trip", id, view: "precontract-replies" });
        const saved = await read(await authorizedFetch("/api/crm/email?" + query, { signal: controller.signal }));
        if (!current) return;
        setSummary(saved);
        if (!saved.sentAt || !auto && refresh === 0) { setPhase("done"); return; }
        setPhase("checking");
        const result = await read(await authorizedFetch("/api/crm/email", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
          body: JSON.stringify({ scope: "trip", id, action: "sync-precontract" }),
        }));
        if (!current) return;
        setSummary(result);
        setPhase("done");
      } catch {
        if (current) setPhase("error");
      }
    }
    void run();
    return () => { current = false; controller.abort(); };
  }, [authorizedFetch, id, auto, revision, refresh]);

  const busy = phase === "loading" || phase === "checking";
  return <section aria-label="Respostas ao pré-contratual" className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="font-semibold text-slate-900">Respostas ao pré-contratual</h3>
        <p role="status" className="text-sm text-slate-700">
          {summary?.replies.length ? summary.replies.length + (summary.replies.length === 1 ? " resposta registada" : " respostas registadas") + " · Última: " + format(summary.replies[0].occurred_at)
            : phase === "error" ? "Não foi possível confirmar se há respostas."
            : busy ? "A procurar respostas…"
            : summary?.sentAt ? "Ainda sem respostas associadas." : "Pré-contratual ainda não enviado pelo CRM."}
        </p>
        {summary?.replies.length && busy ? <p className="text-xs text-slate-600">A verificar se há novas respostas…</p> : null}
        {phase === "error" && summary?.replies.length ? <p role="alert" className="text-xs text-red-700">Não foi possível verificar se há novas respostas.</p> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {(summary?.sentAt || phase === "error") && <button type="button" disabled={busy} onClick={() => setRefresh(count => count + 1)}
          className="min-h-10 rounded-lg border px-3 text-sm disabled:opacity-50">{phase === "error" ? "Tentar novamente" : "Atualizar"}</button>}
        <button type="button" onClick={onOpen} className="min-h-10 rounded-lg border px-3 text-sm">Ver comunicações</button>
      </div>
    </div>
    {summary?.replies.map(reply => <details key={reply.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
      <summary className="cursor-pointer break-words"><strong>{reply.subject}</strong> · {format(reply.occurred_at)}</summary>
      <p className="mt-2 break-all text-xs text-slate-700">{reply.sender}</p>
      <p className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words">{reply.body}</p>
      {reply.attachments.length > 0 && <p className="mt-2 text-xs text-slate-700">Anexos no email: {reply.attachments.map(item => item.filename).join(", ")}</p>}
    </details>)}
  </section>;
}
