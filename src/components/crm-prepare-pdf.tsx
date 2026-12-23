"use client";
import { useEffect, useRef, useState } from "react";
import { officeButton, officeInput, officeSecondary, type AuthorizedFetch } from "@/lib/crm-office-types";
import { downloadNasFile, finalizeNasFile, isNasFile, saveNasFile, uploadNasFile, type CrmStoredFile, type NasPending } from "@/lib/crm-nas-client";
import { canPrepareStoredPdf, pdfPreparationLimits, type PageRotation } from "@/lib/crm-pdf-preparation-rules";

type Choice = { id: string; pages: string; rotation: PageRotation };
type Prepared = { file: File; sourceIds: string[]; sourceSize: number; reduced?: boolean };
const humanSize = (bytes: number) => bytes >= 1024 * 1024 ?
  (bytes / (1024 * 1024)).toLocaleString("pt-PT", { maximumFractionDigits: 2 }) + " MB" :
  Math.max(1, Math.round(bytes / 1024)).toLocaleString("pt-PT") + " KB";

export default function CrmPreparePdf({ tripId, files, authorizedFetch, disabled, onSaved }: {
  tripId: string; files: CrmStoredFile[]; authorizedFetch: AuthorizedFetch; disabled: boolean; onSaved: (saved: CrmStoredFile) => void;
}) {
  const available = files.filter(canPrepareStoredPdf);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [name, setName] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [pending, setPending] = useState<NasPending | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const lock = disabled || busy || !!pending;
  const eligible = choices.length > 0 && choices.every(choice => available.some(file => file.id === choice.id));
  const sourcesCurrent = prepared?.sourceIds.every(id => available.some(file => file.id === id));
  const optimize = choices.length === 1 && !choices[0].pages.trim() && !choices[0].rotation;
  function invalidate() {
    setPrepared(null); setReviewed(false); setInfo(""); setError("");
  }
  function toggle(id: string) {
    invalidate();
    setChoices(current => current.some(item => item.id === id) ? current.filter(item => item.id !== id) :
      [...current, { id, pages: "", rotation: 0 }]);
  }
  function edit(index: number, patch: Partial<Choice>) {
    invalidate();
    setChoices(current => current.map((choice, i) => i === index ? { ...choice, ...patch } : choice));
  }
  function move(index: number, delta: number) {
    invalidate();
    setChoices(current => {
      const next = [...current];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });
  }

  async function generate(light: boolean) {
    if (lock || busyRef.current || !eligible || light && !optimize) return;
    busyRef.current = true; setBusy(true); invalidate();
    try {
      // Only download files explicitly selected in this trip. Never upload to a third party.
      const inputs = [];
      let sourceSize = 0;
      for (const choice of choices) {
        const stored = available.find(item => item.id === choice.id);
        if (!stored) throw Error("Um documento deixou de estar disponível.");
        const file = await downloadNasFile(authorizedFetch, stored.drive_file_id, pdfPreparationLimits.outputBytes);
        sourceSize += file.size;
        if (sourceSize > pdfPreparationLimits.inputBytes) throw Error("Os documentos selecionados excedem os 40 MB.");
        inputs.push({ file, pages: choice.pages, rotation: choice.rotation });
      }
      const { optimizePdf, preparePdf } = await import("@/lib/crm-prepare-pdf");
      const sourceIds = choices.map(item => item.id);
      if (light) {
        const result = await optimizePdf(inputs[0].file);
        if (!result.reduced) {
          setInfo("Não foi possível reduzir este PDF sem perda de qualidade. Usa o original.");
          return;
        }
        setPrepared({ file: result.file, sourceIds, sourceSize, reduced: true });
      } else {
        const defaultName = inputs.length > 1 ? "Dossiê de viagem" : inputs[0].file.name.replace(/\.pdf$/i, "") + " - copia";
        const file = await preparePdf(inputs, name.trim() || defaultName);
        setPrepared({ file, sourceIds, sourceSize });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível preparar o PDF.");
    } finally { busyRef.current = false; setBusy(false); }
  }

  async function save() {
    if (!prepared || !reviewed || disabled || busyRef.current || !sourcesCurrent) return;
    busyRef.current = true; setBusy(true); setError(""); setInfo("");
    try {
      // Retry the association of the same copy, not its upload.
      const receipt = pending ?? await uploadNasFile(authorizedFetch, prepared.file, { tripId });
      setPending(receipt);
      const saved = await finalizeNasFile(authorizedFetch, receipt);
      if (!saved?.id || !isNasFile(saved.drive_file_id) || saved.invoice_client_id) throw Error("Não foi possível confirmar a associação da cópia.");
      onSaved(saved);
      setPending(null); setPrepared(null); setReviewed(false); setChoices([]); setName("");
      setInfo("PDF guardado nesta viagem como documento separado. Os originais não foram alterados.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível guardar a cópia.");
    } finally { busyRef.current = false; setBusy(false); }
  }

  if (!available.length && !prepared && !pending) return null;
  return <details className="mt-4 rounded-xl border border-slate-200 p-3 sm:p-4">
    <summary className="cursor-pointer font-semibold">Preparar PDF</summary>
    <div className="mt-3 space-y-3">
      <p className="text-sm text-slate-600">Extrai ou roda páginas, junta documentos para o dossiê ou prepara uma cópia leve sem perda de qualidade. Seleciona apenas documentos adequados à viagem; faturas, passaportes, documentos protegidos e assinados devem permanecer intactos. Os marcadores e a navegação interna podem não passar para o dossiê; para um roteiro interativo, anexa o original. Nada é enviado ao cliente nesta operação.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {info && <p role="status" className="text-sm text-emerald-800">{info}</p>}
      <fieldset disabled={lock} className="space-y-2">
        <legend className="text-sm font-bold">Escolhe os PDFs ({choices.length}/{pdfPreparationLimits.files})</legend>
        <div className="max-h-64 space-y-2 overflow-auto rounded-lg border border-slate-200 p-3">
          {available.map(file => {
            const checked = choices.some(choice => choice.id === file.id);
            return <label key={file.id} className="flex items-start gap-2 text-sm break-all">
              <input className="mt-1 size-4 shrink-0 appearance-auto accent-orange-800" type="checkbox" checked={checked}
                disabled={!checked && choices.length >= pdfPreparationLimits.files} onChange={() => toggle(file.id)} />
              <span>{file.file_name}</span>
            </label>;
          })}
        </div>
      </fieldset>
      {choices.length > 0 && <fieldset className="space-y-2" disabled={lock}>
        <legend className="text-sm font-bold">Ordem dos documentos e páginas</legend>
        {choices.map((choice, index) => <div key={choice.id} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <span className="min-w-0 flex-1 text-sm font-medium break-all">{index + 1}. {available.find(file => file.id === choice.id)?.file_name || "Documento indisponível"}</span>
            <button type="button" className={officeSecondary} aria-label={"Subir documento " + (index + 1)} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
            <button type="button" className={officeSecondary} aria-label={"Descer documento " + (index + 1)} disabled={index === choices.length - 1} onClick={() => move(index, 1)}>↓</button>
          </div>
          <label className="text-xs font-medium">Páginas (vazio = todas)
            <input className={officeInput} maxLength={1500} placeholder="1,3-5" value={choice.pages} onChange={event => edit(index, { pages: event.target.value })} />
          </label>
          <label className="text-xs font-medium">Rodar estas páginas
            <select className={officeInput} value={choice.rotation} onChange={event => edit(index, { rotation: Number(event.target.value) as PageRotation })}>
              <option value="0">Manter orientação</option><option value="90">+90°</option><option value="180">+180°</option><option value="270">+270°</option>
            </select>
          </label>
        </div>)}
        <label className="block text-xs font-medium">Nome do novo PDF (opcional)
          <input className={officeInput} maxLength={140} placeholder={choices.length > 1 ? "Dossiê de viagem" : "Cópia do documento"} value={name}
            onChange={event => { invalidate(); setName(event.target.value); }} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={officeButton + " min-h-11"} disabled={!eligible} onClick={() => void generate(false)}>
            {busy ? "A preparar…" : choices.length > 1 ? "Criar dossiê de viagem" : "Preparar cópia PDF"}
          </button>
          {optimize && <button type="button" className={officeSecondary + " min-h-11"} disabled={!eligible} onClick={() => void generate(true)}>Preparar cópia leve</button>}
        </div>
      </fieldset>}
      {prepared && <div className="space-y-3 rounded-xl border border-slate-200 p-3">
        <p className="text-sm font-semibold break-all">{prepared.file.name} · {humanSize(prepared.file.size)}</p>
        <p className="text-xs text-slate-600">{prepared.reduced ? "Original: " + humanSize(prepared.sourceSize) + " · Redução sem reamostragem de imagens." : "Cópia derivada para consulta; preserva os documentos originais."}</p>
        <PdfPreview key={prepared.file.name + ":" + prepared.file.size} file={prepared.file} />
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4 shrink-0 appearance-auto accent-orange-800" checked={reviewed}
          disabled={busy || !!pending} onChange={event => setReviewed(event.target.checked)} />
          <span>Revisei o resultado, a informação e a ordem das páginas.</span></label>
        {!sourcesCurrent && <p role="alert" className="text-sm text-red-700">A seleção foi alterada entretanto. Não é possível guardar esta cópia.</p>}
        {pending && <p role="status" className="text-sm text-amber-800">Cópia carregada; falta concluir a sua associação à viagem.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={officeButton} disabled={disabled || busy || !reviewed || !sourcesCurrent} onClick={() => void save()}>{busy ? "A guardar…" : pending ? "Concluir associação" : "Guardar na viagem"}</button>
          <button type="button" className={officeSecondary} disabled={busy} onClick={() => saveNasFile(prepared.file)}>Descarregar cópia</button>
          {!pending && <button type="button" className={officeSecondary} disabled={busy} onClick={invalidate}>Descartar cópia</button>}
        </div>
      </div>}
      <p className="text-xs text-slate-500">Apenas PDFs do NAS associados a esta viagem. Máximo de 10 documentos, 40 MB de entrada e 150 páginas. A cópia não substitui qualquer original.</p>
    </div>
  </details>;
}

/** Render a single page via the existing locally hosted PDF.js worker: no PDF JS, links or remote upload. */
export function PdfPreview({ file }: { file: File }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    async function render() {
      const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
      if (cancelled) return;
      const assets = "/ocr-assets/pdf";
      GlobalWorkerOptions.workerSrc = assets + "/pdf.worker.min.mjs";
      const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false,
        wasmUrl: assets + "/wasm/", cMapUrl: assets + "/cmaps/", cMapPacked: true, standardFontDataUrl: assets + "/standard_fonts/", iccUrl: assets + "/iccs/" });
      cleanup = () => { void task.destroy().catch(() => {}); };
      if (cancelled) { cleanup(); return; }
      const pdf = await task.promise;
      if (cancelled || !canvas.current) return;
      setCount(pdf.numPages);
      const selected = await pdf.getPage(page);
      if (cancelled || !canvas.current) return;
      const natural = selected.getViewport({ scale: 1 });
      const viewport = selected.getViewport({ scale: Math.min(2, 1600 / Math.max(natural.width, natural.height)) });
      const element = canvas.current; const context = element.getContext("2d");
      if (!context) throw Error();
      element.width = Math.ceil(viewport.width); element.height = Math.ceil(viewport.height);
      const painting = selected.render({ canvas: element, canvasContext: context, viewport });
      cleanup = () => { painting.cancel(); void task.destroy().catch(() => {}); };
      await painting.promise;
      if (!cancelled) setLoading(false);
    }
    void render().catch(() => {
      if (!cancelled) { setError("Não foi possível apresentar esta página. Descarrega a cópia para a rever."); setLoading(false); }
    });
    return () => { cancelled = true; cleanup(); };
  }, [file, page]);
  function go(number: number) {
    setError(""); setLoading(true); setPage(number);
  }
  return <section aria-label="Pré-visualização do PDF preparado" className="space-y-2">
    {count > 0 && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <button type="button" className={officeSecondary} disabled={loading || page <= 1} onClick={() => go(page - 1)}>Anterior</button>
      <span>Página {page} de {count}</span>
      <button type="button" className={officeSecondary} disabled={loading || page >= count} onClick={() => go(page + 1)}>Seguinte</button>
    </div>}
    {loading && <p role="status" className="text-xs">A renderizar página…</p>}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    <canvas ref={canvas} aria-label={"Pré-visualização da página " + page} className="mx-auto block max-h-[60vh] max-w-full object-contain rounded-lg border border-slate-200 bg-white" />
  </section>;
}
