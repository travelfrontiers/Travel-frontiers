"use client";
import { useEffect, useRef, useState } from "react";
import { chooseDriveFiles, driveDocumentTypes, type DrivePickerConfig } from "@/lib/crm-drive-picker";
import { officeSecondary } from "@/lib/crm-office-types";
import { authorizeDrive, drive, loadGoogle } from "@/lib/crm-drive-client";
import { uploadCrmDriveFile } from "@/lib/crm-drive-upload";
import { uploadNasFile, finalizeNasFile, type NasPending } from "@/lib/crm-nas-client";
import CrmStoredDocument from "./crm-stored-document";
type StoredFile = { id: string; drive_file_id: string; file_name: string; mime_type: string };
type ProposalFile = { proposal_id: string; version: number; proposal_title: string; file_name: string; drive_file_id: string };
type DriveSelection = { id: string; name: string; mimeType: string; source: "upload" | "picker" };
async function folder(token: string, entity: string, name: string, parent?: string) {
  const q = `trashed = false and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='tfCrmFolder' and value='${entity}' }`;
  const result = await drive(token, "files?" + new URLSearchParams({ q, fields: "files(id)", pageSize: "1" }));
  if (result.files?.[0]) return result.files[0].id as string;
  const created = await drive(token, "files?fields=id", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: name.slice(0, 200), mimeType: "application/vnd.google-apps.folder", appProperties: { tfCrmFolder: entity }, ...(parent ? { parents: [parent] } : {}) }) });
  return created.id as string;
}
export default function CrmDriveDocuments({ authorizedFetch, tripId, clientId, title, initialFile, onUploaded, includeProposalFiles, onChooseLinked, multiple }: {
  authorizedFetch: (url: string, init?: RequestInit) => Promise<Response>; tripId?: string; clientId?: string; title: string; includeProposalFiles?: boolean; initialFile?: File | null; onUploaded?: (file: StoredFile, original?: File) => void | Promise<void>; onChooseLinked?: (file: StoredFile) => void; multiple?: boolean;
}) {
  const [nasEnabled,setNasEnabled]=useState(false);
  const [nasPending,setNasPending]=useState<{pending:NasPending;original:File}|null>(null);
  const [proposalFiles, setProposalFiles] = useState<ProposalFile[]>([]);
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [picker, setPicker] = useState<DrivePickerConfig | null>(null);
  const pickerRequest = useRef<AbortController | null>(null);
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [message, setMessage] = useState("");
  const [selected, setSelected] = useState<File[]>([]);
  const [pending, setPending] = useState<DriveSelection | null>(null);
  useEffect(() => { if (initialFile) setSelected([initialFile]); }, [initialFile]);
  useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams();
    query.set(tripId ? "trip_id" : "client_id", tripId || clientId || "");
    if (includeProposalFiles) query.set("proposals", "1");
    Promise.all([authorizedFetch("/api/crm/drive?" + query), authorizedFetch("/api/crm/nas")]).then(async ([response,nasResponse]) => {
      const nas=await nasResponse.json();
      if(!nasResponse.ok)throw Error(nas.error||"Não foi possível verificar o armazenamento.");
      if(!cancelled)setNasEnabled(nas.writeEnabled===true);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível carregar os documentos.");
      if (cancelled) return;
      setProposalFiles(result.proposalFiles || []);
      setFiles(result.files); setGoogleClientId(result.clientId); setPicker(result.picker || null);
      if (nas.writeEnabled===true) {if(!nas.configured)throw Error("Armazenamento NAS não configurado. Não foi utilizado o Drive.");setReady(true);}
      else if (result.clientId) { await loadGoogle(); if (!cancelled) setReady(true); }
    }).catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "Não foi possível ligar ao Drive."); });
    return () => { cancelled = true; pickerRequest.current?.abort(); };
  }, [authorizedFetch, tripId, clientId, includeProposalFiles]);
  async function associate(file: DriveSelection, original?: File) {
    setPending(file);
    const existing = files.find(item => item.drive_file_id === file.id);
    let saved = existing;
    if (!saved) {
      const response = await authorizedFetch("/api/crm/drive", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trip_id: tripId || null, client_id: clientId || null, drive_file_id: file.id,
          file_name: file.name.slice(0, 240), mime_type: file.mimeType }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível associar o ficheiro.");
      const linkedFile = result.file as StoredFile;
      saved = linkedFile;
      setFiles(current => [linkedFile, ...current.filter(item => item.id !== linkedFile.id)]);
    }
    setPending(null);
    if (original) setSelected(current => current.filter(item => item !== original));
    setMessage(existing ? "Este ficheiro já está nesta ficha." : file.source === "picker" ? "Ficheiro do Drive associado à ficha." : "Ficheiro guardado no Drive e associado à ficha.");
    await onUploaded?.(saved, original);
  }

  async function upload() {
    if ((!selected.length && !pending && !nasPending) || (!nasEnabled && !googleClientId)) return;
    if (selected.some(file => !driveDocumentTypes.includes(file.type) || file.size > 20 * 1024 * 1024 || file.size === 0)) {
      setError("Escolhe um PDF, JPG ou PNG até 20 MB."); return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      if(nasEnabled){
        const finish=async (receipt:NasPending,original:File)=>{
          const saved=await finalizeNasFile(authorizedFetch,receipt);
          setNasPending(null);setFiles(current=>[saved,...current.filter(item=>item.id!==saved.id)]);
          setSelected(current=>current.filter(item=>item!==original));
          setMessage("Ficheiro guardado no NAS e associado à ficha.");
          await onUploaded?.(saved,original);
        };
        if(nasPending){await finish(nasPending.pending,nasPending.original);}
        else for(const file of selected){const receipt=await uploadNasFile(authorizedFetch,file,{tripId,clientId});setNasPending({pending:receipt,original:file});await finish(receipt,file);}
      }
      else if (pending) await associate(pending, pending.source === "upload" ? selected[0] : undefined);
      else {
        const token = await authorizeDrive(googleClientId!);
        const root = await folder(token, "root", "Travel Frontiers CRM");
        const destination = await folder(token, (tripId ? "trip-" + tripId : "client-" + clientId), (tripId ? "Viagem · " : "Cliente · ") + title, root);
        for (const file of selected) {
          const uploaded = await uploadCrmDriveFile(file, token, destination);
          await associate({ ...uploaded, source: "upload" }, file);
        }
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar o ficheiro."); }
    finally { setBusy(false); }
  }

  async function pick() {
    if (!picker || !googleClientId || pickerRequest.current) return;
    const request = new AbortController();
    pickerRequest.current = request;
    setPicking(true);
    setBusy(true); setError(""); setMessage("");
    try {
      const selectedFile = await chooseDriveFiles(picker, authorizeDrive(googleClientId, request.signal), request.signal);
      if (!selectedFile) return;
      const result = await drive(selectedFile.token, "files/" + encodeURIComponent(selectedFile.ids[0]) +
        "?supportsAllDrives=true&fields=id,name,mimeType,trashed", { signal: request.signal });
      if (request.signal.aborted) return;
      if (result.trashed || typeof result.name !== "string" || !result.name.trim() || !driveDocumentTypes.includes(result.mimeType)) {
        throw new Error("Escolhe um PDF, JPG ou PNG disponível no Drive.");
      }
      setPicking(false);
      await associate({ id: selectedFile.ids[0], name: result.name, mimeType: result.mimeType, source: "picker" });
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível escolher o ficheiro do Drive.");
    } finally {
      pickerRequest.current = null;
      setPicking(false);
      setBusy(false);
    }
  }
  async function unlink(file: StoredFile) {
    if (!window.confirm("Retirar esta ligação da ficha? O ficheiro original não será apagado.")) return;
    setBusy(true); setError("");
    try {
      const response = await authorizedFetch("/api/crm/drive", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: file.id }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      setFiles((current) => current.filter((item) => item.id !== file.id));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível retirar a ligação."); }
    finally { setBusy(false); }
  }
  const categories=["Reservas e vouchers","Apólices","Comprovativos","Roteiros","Outros documentos"];
  const category=(name:string)=>{const v=name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();return /apolic|seguro|insure/.test(v)?"Apólices":/comprov|recibo|pagamento|transferencia|receipt/.test(v)?"Comprovativos":/roteiro|itinerar/.test(v)?"Roteiros":/voucher|reserva|booking|bilhete|ticket|flight|hotel/.test(v)?"Reservas e vouchers":"Outros documentos";};
  return <section className="mt-5 border-t border-slate-200 pt-4"><h4 className="text-sm font-semibold">Documentos da ficha · {files.length}</h4>
    <p className="mt-1 text-xs text-slate-500">{nasEnabled ? "Os novos ficheiros são guardados no NAS. Os documentos anteriores continuam disponíveis." : "Escolhe um ficheiro já no Drive ou envia um novo do teu dispositivo."}</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="mt-2 text-sm text-emerald-700">{message}</p>}
    {categories.map(label=>{const group=files.filter(file=>category(file.file_name)===label);return group.length?<details key={label} open className="mt-3 rounded-lg border border-slate-200 p-2"><summary className="cursor-pointer text-sm font-semibold">{label} · {group.length}</summary><ul className="mt-3 space-y-2">{group.map((file) => <li key={file.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-sm"><CrmStoredDocument className="min-w-0 break-all font-medium text-orange-800 underline" id={file.drive_file_id} authorizedFetch={authorizedFetch}>{file.file_name}</CrmStoredDocument>{onChooseLinked && <button type="button" disabled={busy} onClick={() => onChooseLinked(file)} className="shrink-0 text-xs font-semibold underline">Usar como apólice</button>}<button type="button" disabled={busy} onClick={() => void unlink(file)} className="shrink-0 text-xs text-slate-600 underline">Retirar ligação</button></li>)}</ul></details>:null;})}
    {!files.length&&<p className="mt-2 text-sm text-slate-500">Sem documentos associados.</p>}
    {files.length>0&&<p className="mt-2 text-xs text-slate-500">Agrupamento visual por nome do ficheiro; os originais e ligações não são alterados.</p>}
    {proposalFiles.length > 0 && <section className="mt-4">
      <h5 className="text-sm font-semibold">Documentos das propostas</h5>
      <ul className="mt-2 space-y-2">{proposalFiles.map(file => <li key={file.proposal_id + ":" + file.version}
        className="rounded-xl bg-slate-50 p-3 text-sm break-words">
        <p>{file.proposal_title} · versão {file.version}</p>
        <CrmStoredDocument className="inline-flex min-h-11 items-center font-medium text-orange-800 underline" id={file.drive_file_id} authorizedFetch={authorizedFetch}>{file.file_name}</CrmStoredDocument>
      </li>)}</ul>
    </section>}
    {!nasEnabled && picker && <button type="button" className={"mt-3 " + officeSecondary} disabled={!ready || busy || Boolean(pending)} onClick={() => void pick()}>Escolher do Google Drive</button>}
    {picking && <button type="button" className={"ml-2 mt-3 " + officeSecondary} onClick={() => pickerRequest.current?.abort()}>Cancelar seleção</button>}
    {pending && <p className="mt-2 text-xs text-slate-600">Por associar: {pending.name} <button type="button" disabled={busy} className="underline" onClick={() => { setPending(null); setError(""); }}>Cancelar associação</button></p>}
    {selected.length > 0 && <p className="mt-2 text-xs text-slate-600">Por guardar: {selected.map(file => file.name).join(", ")}</p>}
    {!nasEnabled && !googleClientId ? <p className="mt-3 text-xs text-amber-800">A ligação ao Google Drive precisa de ser concluída na configuração do CRM.</p> :
      <div className="mt-3 flex flex-wrap items-center gap-2"><label className="min-w-0 flex-1 text-xs font-medium">PDF, JPG ou PNG · até 20 MB<input aria-label="Ficheiro para guardar" key={files.length} type="file" multiple={multiple??!onChooseLinked} accept="application/pdf,image/jpeg,image/png" disabled={busy || Boolean(pending) || Boolean(nasPending)} onChange={(event) => setSelected(Array.from(event.target.files ?? []))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label><button type="button" disabled={busy || !ready || (!selected.length && !pending && !nasPending)} onClick={() => void upload()} className="rounded-full bg-orange-800 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60">{busy ? "A guardar…" : pending || nasPending ? "Concluir associação" : nasEnabled ? "Guardar no NAS" : "Guardar no Drive"}</button></div>}
  </section>;
}
