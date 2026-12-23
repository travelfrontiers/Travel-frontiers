"use client";

import { Smartphone } from "lucide-react";
import { useState } from "react";

type Props = { authorizedFetch: (url: string, init?: RequestInit) => Promise<Response> };

export default function CrmIphoneWidgetSetup({ authorizedFetch }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details className="mb-4 text-sm text-slate-700" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="w-fit cursor-pointer rounded-lg px-2 py-2 font-semibold hover:bg-slate-100">
        <Smartphone aria-hidden="true" className="mr-1 inline size-4" /> Widget do iPhone
      </summary>
      {open && <Pairing authorizedFetch={authorizedFetch} />}
    </details>
  );
}

function Pairing({ authorizedFetch }: Props) {
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold hover:border-slate-600 disabled:opacity-50";
  async function prepare() {
    setBusy(true);
    setStatus("");
    try {
      const response = await authorizedFetch("/api/crm/iphone-widget", { method: "POST", cache: "no-store" });
      if (response.status === 503) {
        setStatus("A ligação ao widget ainda não está ativa.");
        return;
      }
      if (!response.ok) throw new Error();
      const data: unknown = await response.json();
      if (!data || typeof data !== "object" || !("token" in data) ||
        typeof data.token !== "string" || !/^[0-9a-f]{64}$/.test(data.token)) throw new Error();
      setKey(data.token);
      setStatus("A chave está pronta a copiar.");
    } catch {
      setStatus("Não foi possível preparar a ligação. Confirma que tens sessão iniciada no CRM.");
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      setKey(null);
      setStatus("Chave copiada. Cola-a diretamente no Scriptable.");
    } catch {
      setStatus("Não foi possível copiar. Abre o CRM no Safari e tenta novamente.");
    }
  }
  return (
    <div className="mt-1 max-w-lg space-y-3 rounded-xl border border-slate-200 bg-white p-3">
      <p>Prepara a ligação no iPhone e cola a chave em <strong>Scriptable → Ligar ou testar CRM</strong>. A chave só dá acesso ao resumo de pagamentos, check-ins e ações de viagem.</p>
      {key ? <button type="button" className={button} onClick={() => void copy()}>Copiar chave</button> :
        <button type="button" className={button} disabled={busy} onClick={() => void prepare()}>{busy ? "A preparar…" : "Preparar ligação"}</button>}
      {status && <p role="status">{status}</p>}
    </div>
  );
}
