"use client";
import { useEffect, useState, type FormEvent } from "react";
import { officeInput, officeSecondary, type AuthorizedFetch } from "@/lib/crm-office-types";

export function CrmCancellationTerms({ id, authorizedFetch }: { id: string; authorizedFetch: AuthorizedFetch }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void (async () => {
      try {
        const response = await authorizedFetch("/api/crm/reservation-flow?view=cancellation&trip_id=" + encodeURIComponent(id), { signal: controller.signal });
        const result = await response.json();
        if (!response.ok || typeof result.cancellationTerms !== "string") throw new Error(result.error || "Não foi possível carregar as condições de cancelamento.");
        if (!controller.signal.aborted) { setSaved(result.cancellationTerms);setDraft(result.cancellationTerms); }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível carregar as condições de cancelamento.");
      }
    })();
    return () => controller.abort();
  }, [authorizedFetch,id,retry]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || saved === null || draft === saved) return;
    if (saved && !draft.trim() && !window.confirm("Retirar da ficha o texto de cancelamento guardado?")) return;
    setBusy(true);setError("");setNotice("");
    try {
      const response = await authorizedFetch("/api/crm/reservation-flow", {
        method:"POST",headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ action:"save-cancellation", trip_id:id, cancellation_terms:draft }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.cancellationTerms !== "string") throw new Error(result.error || "Não foi possível guardar.");
      setSaved(result.cancellationTerms);setDraft(result.cancellationTerms);
      setNotice(result.cancellationTerms ? "Guardado. O texto fica disponível no próximo rascunho do pré-contratual." : "Texto retirado da ficha.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível guardar.");
    } finally {setBusy(false);}
  }
  return <form onSubmit={save} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
    <label className="block text-sm font-semibold">Datas e condições de cancelamento
      <textarea className={officeInput} maxLength={6000} rows={4} disabled={busy || saved === null}
        value={draft} onChange={event => {setDraft(event.currentTarget.value);setNotice("");}}
        placeholder="Cola aqui as datas, percentagens e condições que o operador indicou." />
    </label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="text-sm text-slate-700">{notice}</p>}
    {saved === null && error ? <button type="button" className={officeSecondary} onClick={() => setRetry(value => value + 1)}>Tentar carregar novamente</button> :
      <button className={officeSecondary} disabled={busy || saved === null || draft === saved}>{busy ? "A guardar…" : "Guardar condições"}</button>}
  </form>;
}
