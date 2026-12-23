"use client";
import { useEffect, useRef, useState } from "react";
import { chooseDriveFiles, driveDocumentTypes, type DrivePickerConfig } from "@/lib/crm-drive-picker";
import { officeSecondary } from "@/lib/crm-office-types";
import { authorizeDrive, drive, loadGoogle } from "@/lib/crm-drive-client";
import { uploadCrmDriveFile } from "@/lib/crm-drive-upload";
import { uploadNasFile, finalizeNasFile, isNasFile, markNasInvoice, reassignNasInvoice, type CrmStoredFile, type NasPending } from "@/lib/crm-nas-client";
import { invoiceMaxBytes } from "@/lib/crm-invoice-template";
import { invoiceOriginalLabel } from "@/lib/crm-invoice-light-copy";
import CrmStoredDocument from "./crm-stored-document";
import CrmPreparePdf, {PdfPreview} from "./crm-prepare-pdf";
type StoredFile = CrmStoredFile;
type InvoiceContact = { nif?:string|null; id: string; full_name: string };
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
export default function CrmDriveDocuments({ onReadService,revision=0,startInvoice=false, authorizedFetch, tripId, clientId, title, initialFile, onUploaded, includeProposalFiles, onChooseLinked, multiple, invoiceClients, onOpenInvoiceEmail }: {
  authorizedFetch: (url: string, init?: RequestInit) => Promise<Response>; tripId?: string; clientId?: string; title: string; includeProposalFiles?: boolean; initialFile?: File | null; onUploaded?: (file: StoredFile, original?: File) => void | Promise<void>; onChooseLinked?: (file: StoredFile) => void; multiple?: boolean;
  onReadService?:(file:StoredFile)=>void;revision?:number;startInvoice?:boolean; invoiceClients?: InvoiceContact[]; onOpenInvoiceEmail?: () => void;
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
  const [invoiceMode,setInvoiceMode]=useState(startInvoice);
  const [invoiceOwnerId,setInvoiceOwnerId]=useState("");
  const [marking,setMarking]=useState<{fileId:string;clientId:string}|null>(null);
  const canFileInvoice=Boolean(nasEnabled&&tripId&&invoiceClients?.length);
  const [selected, setSelected] = useState<File[]>([]);
  const [lightCopy,setLightCopy]=useState<{source:File;copy:File;pending?:NasPending}|null>(null);
  const largeInvoice=invoiceMode&&canFileInvoice&&selected.length===1&&selected[0].size>invoiceMaxBytes?selected[0]:null;
  const lightPending=Boolean(lightCopy?.pending);

  const [hint,setHint]=useState<{file:File;clientId:string|null;total:string|null}|null>(null);
  const invoiceKeys=JSON.stringify(invoiceClients?.map(({id,nif})=>({id,nif}))??[]);
  const candidate=canFileInvoice&&invoiceMode&&selected.length===1&&selected[0].size<=invoiceMaxBytes?selected[0]:null;
  useEffect(()=>{
    if(!candidate)return;
    const controller=new AbortController();
    const {signal}=controller;
    async function read(file:File){
      const [{readBookingPdfText,scanBookingDocument},{invoiceSuggestion}]=await Promise.all([
        import("@/lib/crm-document-scan"),import("@/lib/crm-invoice-suggestion")
      ]);
      const native=await readBookingPdfText(file,signal).catch(()=>"");
      signal.throwIfAborted();
      const text=native.trim().length>40?native:await scanBookingDocument(file,signal,()=>{});
      if(!signal.aborted)setHint({file,...invoiceSuggestion(text,JSON.parse(invoiceKeys))});
    }
    void read(candidate).catch(()=>{if(!signal.aborted)setHint({file:candidate,clientId:null,total:null});});
    return ()=>controller.abort();
  },[candidate,invoiceKeys]);
  const [pending, setPending] = useState<DriveSelection | null>(null);
  useEffect(() => {
    let cancelled=false;
    if(initialFile)void Promise.resolve().then(()=>{if(!cancelled){setInvoiceMode(false);setSelected([initialFile]);}});
    return ()=>{cancelled=true;};
  }, [initialFile]);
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
  }, [authorizedFetch, tripId, clientId, includeProposalFiles,revision]);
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

  async function prepareLightInvoice(file:File){
    if(busy||lightPending||file.size>20*1024*1024)return;
    setBusy(true);setError("");setMessage("");setLightCopy(null);
    try{
      const {prepareInvoiceLightCopy}=await import("@/lib/crm-invoice-light-copy");
      setLightCopy(await prepareInvoiceLightCopy(file));
    }catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível preparar uma cópia segura.");}
    finally{setBusy(false);}
  }
  // The invoice email still verifies the exact hash of the registered copy. Never replace
  // the original, remove its pages, rasterize it or bypass the recipient/integrity checks.
  async function retainOriginalAndUseCopy(){
    if(!lightCopy||lightCopy.source!==largeInvoice||!tripId||!nasEnabled||busy)return;
    setBusy(true);setError("");setMessage("");
    try{
      const original=new File([lightCopy.source],invoiceOriginalLabel(lightCopy.source.name),{type:"application/pdf"});
      const receipt=lightCopy.pending??await uploadNasFile(authorizedFetch,original,{tripId});
      setLightCopy({...lightCopy,pending:receipt});
      const saved=await finalizeNasFile(authorizedFetch,receipt);
      if(!saved?.id||!isNasFile(saved.drive_file_id)||saved.invoice_client_id)throw Error("O NAS não confirmou a associação do original. A cópia não foi selecionada.");
      setFiles(current=>[saved,...current.filter(item=>item.id!==saved.id)]);
      setSelected([lightCopy.copy]);setLightCopy(null);
      setMessage("O original foi guardado em Documentos. Confirma o cliente e guarda a cópia otimizada separadamente como fatura para envio.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível preservar o original. A cópia não foi selecionada.");}
    finally{setBusy(false);}
  }

  async function upload() {
    if ((!selected.length && !pending && !nasPending) || (!nasEnabled && !googleClientId)) return;
    if (invoiceMode && !nasPending && (!canFileInvoice || !invoiceOwnerId || selected.length!==1
      || !selected[0].name.toLowerCase().endsWith(".pdf") || !selected[0].size || selected[0].size>invoiceMaxBytes)) {
      setError("Escolhe o cliente da fatura e um PDF até 3,8 MB.");return;
    }
    if (!invoiceMode && selected.some(file => !driveDocumentTypes.includes(file.type) || file.size > 20 * 1024 * 1024 || file.size === 0)) {
      setError("Escolhe um PDF, JPG ou PNG até 20 MB."); return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      if(nasEnabled){
        const finish=async (receipt:NasPending,original:File)=>{
          const saved=await finalizeNasFile(authorizedFetch,receipt);
          setNasPending(null);setFiles(current=>[saved,...current.filter(item=>item.id!==saved.id)]);
          setSelected(current=>current.filter(item=>item!==original));
          if(invoiceMode || saved.invoice_client_id)setInvoiceOwnerId("");
          setMessage(saved.invoice_client_id ? "Fatura guardada. Já está disponível em Financeiro → Faturação." : "Ficheiro guardado no NAS e associado à ficha.");
          await onUploaded?.(saved,original);
        };
        if(nasPending){await finish(nasPending.pending,nasPending.original);}
        else for(const file of selected){
          const invoice=invoiceMode ? new File([file],file.name,{type:"application/pdf"}) : null;
          if(invoice&&await invoice.slice(0,5).text()!=="%PDF-")throw Error("Escolhe um PDF válido.");
          const receipt=await uploadNasFile(authorizedFetch,invoice??file,{tripId,clientId,...(invoice&&{invoiceClientId:invoiceOwnerId})});
          setNasPending({pending:receipt,original:file});await finish(receipt,file);
        }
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
  async function markInvoice(file:StoredFile){
    if(!tripId||!marking?.clientId||marking.fileId!==file.id||busy)return;
    setBusy(true);setError("");setMessage("");
    try{
      const updating=Boolean(file.invoice_client_id);
      const updated=updating ? await reassignNasInvoice(authorizedFetch,tripId,marking.clientId,file) :
        await markNasInvoice(authorizedFetch,tripId,marking.clientId,file);
      setFiles(current=>current.map(item=>item.id===updated.id?updated:item));
      setMarking(null);
      setMessage(updating?"Cliente da fatura alterado. O PDF não foi duplicado.":"Fatura marcada. Já está disponível em Financeiro → Faturação.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível atualizar a fatura.");}
    finally{setBusy(false);}
  }
  const categories=["Faturas","Reservas e vouchers","Apólices","Comprovativos","Roteiros","Outros documentos"];
  const category=(name:string)=>{const v=name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();return /apolic|seguro|insure/.test(v)?"Apólices":/comprov|recibo|pagamento|transferencia|receipt/.test(v)?"Comprovativos":/roteiro|itinerar/.test(v)?"Roteiros":/voucher|reserva|booking|bilhete|ticket|flight|hotel/.test(v)?"Reservas e vouchers":"Outros documentos";};
  const uploadControls = <>
    {!nasEnabled && picker && <button type="button" className={"mt-3 " + officeSecondary} disabled={!ready || busy || Boolean(pending)} onClick={() => void pick()}>Escolher do Google Drive</button>}
    {picking && <button type="button" className={"ml-2 mt-3 " + officeSecondary} onClick={() => pickerRequest.current?.abort()}>Cancelar seleção</button>}
    {pending && <p className="mt-2 text-xs text-slate-600">Por associar: {pending.name} <button type="button" disabled={busy} className="underline" onClick={() => { setPending(null); setError(""); }}>Cancelar associação</button></p>}
    {canFileInvoice && <div className="mt-4 flex flex-wrap items-end gap-3">
      <label className="text-xs font-medium">Tipo de documento<select className="mt-1 block rounded-lg border border-slate-300 bg-white p-2" value={invoiceMode?"invoice":"document"} disabled={busy||!!nasPending||lightPending}
        onChange={event=>{setLightCopy(null);setInvoiceMode(event.target.value==="invoice");setInvoiceOwnerId("");setError("");}}>
        <option value="document">Documento</option><option value="invoice">Fatura</option></select></label>
      {invoiceMode && <label className="text-xs font-medium">Cliente da fatura<select className="mt-1 block rounded-lg border border-slate-300 bg-white p-2" value={invoiceOwnerId} disabled={busy||!!nasPending}
        onChange={event=>setInvoiceOwnerId(event.target.value)}><option value="">Escolher cliente…</option>
        {invoiceClients?.map(client=><option key={client.id} value={client.id}>{client.full_name}</option>)}</select></label>}
    </div>}
    {candidate&&<div role="status" className="mt-2 text-sm">{hint?.file!==candidate?"A ler fatura…":<>
      {hint.total?"Total detetado · "+hint.total+" · ":""}
      {hint.clientId?<button type="button" className="underline" disabled={busy||!!nasPending} onClick={()=>setInvoiceOwnerId(hint.clientId!)}>Usar cliente sugerido pelo NIF · {invoiceClients?.find(c=>c.id===hint.clientId)?.full_name}</button>:"Confirma manualmente o cliente e o total da fatura."}
    </>}</div>}
    {largeInvoice && <div className="mt-3 space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
      <p className="font-semibold">A fatura excede 3,8 MB ({(largeInvoice.size/1_000_000).toFixed(2)} MB).</p>
      <p>Prepara uma cópia sem perda de conteúdo. O original será preservado; documentos assinados, protegidos ou interativos não serão modificados.</p>
      {!lightCopy&&<button type="button" className={officeSecondary} disabled={busy||largeInvoice.size>20*1024*1024} onClick={()=>void prepareLightInvoice(largeInvoice)}>Preparar cópia leve</button>}
      {lightCopy&&lightCopy.source===largeInvoice&&<>
        <p role="status">Cópia: {(lightCopy.copy.size/1_000_000).toFixed(2)} MB. Revê o conteúdo antes de selecionar.</p>
        <div className="grid gap-3 md:grid-cols-2"><div className="min-w-0"><p className="text-xs font-semibold">Original</p><PdfPreview file={lightCopy.source}/></div><div className="min-w-0"><p className="text-xs font-semibold">Cópia otimizada</p><PdfPreview file={lightCopy.copy}/></div></div>
        <div className="flex flex-wrap gap-2"><button className={officeSecondary} disabled={busy} type="button" onClick={()=>void retainOriginalAndUseCopy()}>{lightPending?"Concluir ligação do original":"Guardar original e usar cópia leve"}</button>{!lightPending&&<button className={officeSecondary} disabled={busy} type="button" onClick={()=>setLightCopy(null)}>Cancelar cópia</button>}</div>
      </>}
    </div>}
    {selected.length > 0 && <p className="mt-2 text-xs text-slate-600">Por guardar: {selected.map(file => file.name).join(", ")}</p>}
    {!nasEnabled && !googleClientId ? <p className="mt-3 text-xs text-amber-800">A ligação ao Google Drive precisa de ser concluída na configuração do CRM.</p> :
      <div className="mt-3 flex flex-wrap items-center gap-2"><label className="min-w-0 flex-1 text-xs font-medium">{invoiceMode?"Fatura em PDF · até 3,8 MB":"PDF, JPG ou PNG · até 20 MB"}<input aria-label="Ficheiro para guardar" key={files.length} type="file" multiple={!invoiceMode&&(multiple??!onChooseLinked)} accept={invoiceMode?"application/pdf,.pdf":"application/pdf,image/jpeg,image/png"} disabled={busy || Boolean(pending) || Boolean(nasPending)||lightPending} onChange={event=>{setLightCopy(null);setSelected(Array.from(event.target.files??[]));if(invoiceMode)setInvoiceOwnerId("");}} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label><button type="button" disabled={busy || !ready || (!selected.length && !pending && !nasPending) || (invoiceMode && !invoiceOwnerId && !nasPending)||Boolean(largeInvoice)||lightPending} onClick={() => void upload()} className="rounded-full bg-orange-800 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60">{busy ? "A guardar…" : pending || nasPending ? "Concluir associação" : invoiceMode ? "Guardar fatura" : nasEnabled ? "Guardar no NAS" : "Guardar no Drive"}</button></div>}
  </>;
  return <section className="mt-5 border-t border-slate-200 pt-4"><h4 className="text-sm font-semibold">Documentos da ficha · {files.length}</h4>
    <p className="mt-1 text-xs text-slate-500">{nasEnabled ? "Os novos ficheiros são guardados no NAS. Os documentos anteriores continuam disponíveis." : "Escolhe um ficheiro já no Drive ou envia um novo do teu dispositivo."}</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="mt-2 text-sm text-emerald-700">{message}</p>}
    {invoiceClients!==undefined && uploadControls}
    {tripId && nasEnabled && ready && !startInvoice && !onChooseLinked && <CrmPreparePdf key={tripId} tripId={tripId} files={files} authorizedFetch={authorizedFetch}
      disabled={busy || Boolean(nasPending) || lightPending} onSaved={saved=>setFiles(current=>[saved,...current.filter(item=>item.id!==saved.id)])}/>}
    {categories.map(label=>{const group=files.filter(file=>(file.invoice_client_id?"Faturas":category(file.file_name))===label);return group.length?<details key={label} open className="mt-3 rounded-lg border border-slate-200 p-2"><summary className="cursor-pointer text-sm font-semibold">{label} · {group.length}</summary><ul className="mt-3 space-y-2">{group.map((file) => <li key={file.id} className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <CrmStoredDocument className="break-all font-medium text-orange-800 underline" id={file.drive_file_id} authorizedFetch={authorizedFetch}>{file.file_name}</CrmStoredDocument>
          {file.invoice_client_id && <p className="mt-1 text-xs text-slate-600">{invoiceClients?.find(client=>client.id===file.invoice_client_id)?.full_name}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {onReadService&&!file.invoice_client_id&&isNasFile(file.drive_file_id)&&<button type="button" className="text-xs font-semibold underline" disabled={busy} onClick={()=>onReadService(file)}>Ler serviços</button>}
          {onChooseLinked && <button type="button" disabled={busy} onClick={() => onChooseLinked(file)} className="text-xs font-semibold underline">Usar como apólice</button>}
          {canFileInvoice && file.mime_type==="application/pdf" && isNasFile(file.drive_file_id) && marking?.fileId!==file.id &&
            <button type="button" disabled={busy} onClick={()=>{setMarking({fileId:file.id,clientId:""});setError("");setMessage("");}} className="text-xs font-semibold text-orange-800 underline">{file.invoice_client_id?"Alterar cliente":"Marcar como fatura"}</button>}
          <button type="button" disabled={busy} onClick={() => void unlink(file)} className="text-xs text-slate-600 underline">Retirar ligação</button>
        </div>
      </div>
      {marking?.fileId===file.id && <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-medium">Cliente da fatura<select className="mt-1 block rounded-lg border border-slate-300 bg-white p-2" value={marking.clientId} disabled={busy}
          onChange={event=>setMarking({fileId:file.id,clientId:event.target.value})}><option value="">Escolher cliente…</option>
          {invoiceClients?.filter(client=>client.id!==file.invoice_client_id).map(client=><option key={client.id} value={client.id}>{client.full_name}</option>)}</select></label>
        <button type="button" className={officeSecondary} disabled={busy||!marking.clientId} onClick={()=>void markInvoice(file)}>{file.invoice_client_id?"Guardar alteração":"Confirmar fatura"}</button>
        <button type="button" className={officeSecondary} disabled={busy} onClick={()=>setMarking(null)}>Cancelar</button>
      </div>}
    </li>)}</ul></details>:null;})}
    {!files.length&&<p className="mt-2 text-sm text-slate-500">Sem documentos associados.</p>}
    {files.length>0&&<p className="mt-2 text-xs text-slate-500">As faturas marcadas aparecem no grupo Faturas. Os restantes documentos são agrupados pelo nome.</p>}
    {onOpenInvoiceEmail && files.some(file=>file.invoice_client_id) &&
      <button type="button" className={"mt-3 "+officeSecondary} disabled={busy} onClick={onOpenInvoiceEmail}>Ir para envio de faturas</button>}
    {proposalFiles.length > 0 && <section className="mt-4">
      <h5 className="text-sm font-semibold">Documentos das propostas</h5>
      <ul className="mt-2 space-y-2">{proposalFiles.map(file => <li key={file.proposal_id + ":" + file.version}
        className="rounded-xl bg-slate-50 p-3 text-sm break-words">
        <p>{file.proposal_title} · versão {file.version}</p>
        <CrmStoredDocument className="inline-flex min-h-11 items-center font-medium text-orange-800 underline" id={file.drive_file_id} authorizedFetch={authorizedFetch}>{file.file_name}</CrmStoredDocument>
      </li>)}</ul>
    </section>}
    {invoiceClients===undefined && uploadControls}
  </section>;
}
