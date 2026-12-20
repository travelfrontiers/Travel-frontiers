import { Save, ClipboardCheck, Eye, FileDown, FileText, Smartphone, HardDrive, Languages, MapPin, Compass, Map as MapIcon, BedDouble, Camera, BookOpen, Lightbulb, CalendarDays, WandSparkles, Activity, ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { applyExcursion, excursionDays, reviewSnapshot, review, states, uniqueTips, routeSummary, mapPlace, mapLegs, norm } from "@/lib/itinerary-guide";
import { useEffect, useMemo, useRef, useState } from "react";
import { useClient } from "sanity";
import type { QualityIssue } from "@/lib/itinerary-quality";
import type { ItineraryDraft } from "@/lib/itinerary-draft";
import { studioFetch } from "../studio-fetch";
import { ItineraryGenerationSteps } from "@/components/itinerary-generation-steps";
import { archiveItineraryPdf, ItineraryPdfAssociationError, type ItineraryPdfPending } from "@/lib/crm-itinerary-archive";

import type { ItineraryTarget } from "@/lib/itinerary-workspace";

import type { ItineraryFacts } from "@/lib/crm-itinerary-facts";

const languages:Record<string,string>={"pt-PT":"Português",en:"Inglês",fr:"Francês",es:"Espanhol",de:"Alemão",it:"Italiano",nl:"Neerlandês",sv:"Sueco",da:"Dinamarquês",no:"Norueguês",fi:"Finlandês",id:"Indonésio",ja:"Japonês",ko:"Coreano",zh:"Chinês"};

function qualityKey(id:string,draft:ItineraryDraft,source?:ItineraryFacts|null){
    // Saving can reorder object keys without changing the programme.
    const days=draft.itinerary.days.map(d=>[d.date,d.base,d.excursions,Boolean(d.locked),d.morning,d.afternoon,d.evening,
        d.logistics,d.transports?.map(t=>[t.route,t.departure,t.arrival,t.duration,t.status])??[]]);
    return JSON.stringify([id,days,draft.stays.map(s=>[s.nome,s.entrada,s.saida]),draft.transitDates,source]);
}

type Props = {
    deletion?: { target: ItineraryTarget; onDeleted: () => void };
    id: string;
    title: string;
    source?: string;
    notes: string;
    onDirty: (dirty: boolean) => void;
    tripId?: string;
    importCrmFacts?: () => Promise<ItineraryFacts>;
    noSourceMessage?: string;
};

const fieldClass = "w-full rounded-lg border border-slate-400/45 bg-transparent p-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500";
const buttonClass = "min-h-10 rounded-lg border border-slate-400/45 px-3 py-2 text-sm font-medium hover:border-orange-500 disabled:opacity-50";
const actionClass="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-400/40 px-2.5 py-1.5 text-sm font-medium hover:border-orange-500 disabled:opacity-50 [&_svg]:size-4";
const groupLabel="text-xs font-semibold uppercase tracking-wider opacity-70";
const emptyMeal = { nome: "", porque: "", morada: "", preco: "", maps: "" };

function Field({ anchor, label, value, onChange, multiline = false, type = "text", areaRef }: {
    anchor?:string; areaRef?: React.Ref<HTMLTextAreaElement>;
    label: string; value: string; onChange: (value: string) => void; multiline?: boolean; type?: string;
}) {
    return <label data-jump={anchor} className="block space-y-1 text-sm">
        <span>{label}</span>
        {multiline
            ? <textarea ref={areaRef} className={fieldClass} value={value} rows={4} onChange={event => onChange(event.target.value)} />
            : <input className={fieldClass} type={type} value={value} onChange={event => onChange(event.target.value)} />}
    </label>;
}

async function signatureOf(value:string){
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
}

export function ItineraryPdfReview({ id, title, source, notes, onDirty, tripId, importCrmFacts, noSourceMessage, deletion }: Props) {
    const client = useClient({ apiVersion: "2024-01-18" });
    const [draft, setDraft] = useState<ItineraryDraft | null>(null);
    const [language,setLanguage]=useState("pt-PT");
    const [readyLang,setReadyLang]=useState("pt-PT");
    const [pendingTexts,setPendingTexts]=useState<{key:string;parts:{text:string;edit:boolean}[]}[]>([]);
    const [resuming,setResuming]=useState(false);
    const [progress,setProgress]=useState("");
    const cancelTranslation=useRef(false);
    useEffect(()=>()=>{cancelTranslation.current=true;},[id]);
    const needsTranslation=language!=="pt-PT"&&readyLang!==language;
    const [reviewed,setReviewed]=useState<ItineraryFacts|null>();
    const [crm,setCrm]=useState<ItineraryFacts|null>(null);
    const [showIssues,setShowIssues]=useState(false);
    const [gallery,setGallery]=useState<{source:string;thumbnail:string;author:string;license:string;location:string}[]|null>(null);
    const [place,setPlace]=useState("");
    const [base,setBase]=useState("");
    const [kind,setKind]=useState<"local"|"excursion">("excursion");
    const [editingVisit,setEditingVisit]=useState<number|null>(null);
    const [chosen,setChosen]=useState("");
    const [validation,setValidation]=useState<{key:string;km?:number;country?:string;error?:string;options?:string[]}|null>(null);
    const [tripIndex,setTripIndex]=useState<number|null>(null);
    const target=mapPlace(place);
    const lookup=JSON.stringify({operation:"check-excursion",place:target,base,pins:draft?.mapCoordinates});
    const checkPlace=validation?.key===lookup?validation:null;
    const comparison=useRef<HTMLDivElement>(null);
    const [scope,setScope]=useState("day");
    const [requestText,setRequestText]=useState("");
    const [suggestion,setSuggestion]=useState<ItineraryDraft["itinerary"]["days"][number]|null>(null);
    const [loaded, setLoaded] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [busy, setBusy] = useState("");
    const [message, setMessage] = useState("");
    const [section, setSection] = useState("cover");
    useEffect(()=>{
        if(kind!=="excursion"||!base||!target||section!=="cover")return;
        const controller=new AbortController();
        const timer=setTimeout(async()=>{
            try{
                const r=await studioFetch(client,"/api/generate-itinerary",{method:"POST",headers:{"Content-Type":"application/json"},body:lookup,signal:controller.signal});
                const result=await r.json();
                if(!controller.signal.aborted)setValidation({...result,key:lookup});
            }catch{if(!controller.signal.aborted)setValidation({key:lookup,error:"Falhou a validação. Volta a escrever o local."});}
        },450);
        return ()=>{clearTimeout(timer);controller.abort();};
    },[lookup,client,kind,base,target,section]);
    useEffect(()=>{if(tripIndex!==null)comparison.current?.scrollIntoView?.({block:"start"});},[tripIndex]);
    const [dirty, setDirty] = useState(false);
    const [factsDirty, setFactsDirty] = useState(false);
    const [generationBusy, setGenerationBusy] = useState(false);
    const locked = Boolean(busy || generationBusy || suggestion);
    const [accepted,setAccepted]=useState("");
    const [crmFailed,setCrmFailed]=useState(false);
    const [verified,setVerified]=useState("");
    const [quality,setQuality]=useState<{key:string;issues?:QualityIssue[];waiting?:string;error?:string}>();
    const [showQuality,setShowQuality]=useState(false);
    const qualityRequest=useRef<AbortController|null>(null);
    useEffect(()=>()=>qualityRequest.current?.abort(),[id]);
    const currentKey=useMemo(()=>draft?qualityKey(id,draft,reviewed):"",[id,draft,reviewed]);
    const reviewingKey=useRef("");
    useEffect(()=>{
        if(factsDirty || reviewingKey.current!==currentKey) qualityRequest.current?.abort();
    },[currentKey,factsDirty]);
    const assessment=!factsDirty&&quality?.key===currentKey?quality:undefined;
    const pendingReview=Boolean(assessment&&!assessment.error&&!assessment.issues);

    async function checkQuality(value:ItineraryDraft){
        qualityRequest.current?.abort();
        const controller=new AbortController();
        controller.signal.addEventListener("abort",()=>setQuality(prev=>prev && !prev.error && !prev.issues?undefined:prev),{once:true});
        qualityRequest.current=controller;
        const key=qualityKey(id,value,reviewed);
        reviewingKey.current=key;
        setQuality({key});
        setShowQuality(false);
        try{
            const request=()=>studioFetch(client,"/api/generate-itinerary",{
                method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,
                body:JSON.stringify({operation:"quality-review",draftId:id,draft:value})
            });
            let response=await request();
            const seconds=Number(response.headers?.get("Retry-After"));
            const time=(at:number)=>new Date(at).toLocaleTimeString("pt-PT",{timeZone:"Europe/Lisbon"});
            if(response.status===429 && seconds>0 && seconds<=60 && !controller.signal.aborted){
                setQuality({key,waiting:"Limite temporário. Nova tentativa às "+time(Date.now()+seconds*1000)+" (Lisboa). Podes continuar."});
                await new Promise<void>((resolve)=>{
                    const timer=setTimeout(resolve,seconds*1000);
                    controller.signal.addEventListener("abort",()=>{clearTimeout(timer);resolve();},{once:true});
                });
                if(controller.signal.aborted)return;
                setQuality({key});
                response=await request();
            }
            if(response.status===429){
                const info=await response.json().catch(()=>({}));
                const at=info.retryAt || Date.now()+Number(response.headers?.get("Retry-After"))*1000;
                const reason=info.daily?"Limite diário atingido.":"Limite temporário atingido.";
                const next=at>Date.now()?" Tenta a partir de "+new Date(at).toLocaleString("pt-PT",{timeZone:"Europe/Lisbon"})+" (Lisboa).":" Tenta mais tarde.";
                if(!controller.signal.aborted)setQuality({key,error:reason+next});
                return;
            }
            if(!response.ok)throw new Error(String(response.status));
            const data=await response.json();
            if(!Array.isArray(data.issues))throw new Error();
            if(!controller.signal.aborted)setQuality({key,issues:data.issues});
        }catch(error){
            if(!controller.signal.aborted)setQuality({key,error:error instanceof Error&&error.message==="429"?
                "Limite da IA atingido. Podes rever mais tarde.":"Revisão por IA indisponível. Podes continuar."});
        }
    }

    const [feedback,setFeedback]=useState<{snapshot:string;text:string}>();
    const facts=useMemo(()=>crm?{...reviewed,...crm}:reviewed,[reviewed,crm]);
    const issues=useMemo(()=>draft?review(draft,facts):[],[draft,facts]);
    const snapshot=useMemo(()=>draft?reviewSnapshot(draft,facts,issues):"",[draft,facts,issues]);
    const important=issues.filter(issue=>issue.important).length;
    const validated=Boolean(accepted&&snapshot&&verified===snapshot&&!factsDirty&&!crmFailed&&(!importCrmFacts||crm));
    useEffect(()=>{
        if(!accepted||!importCrmFacts||crm||crmFailed||busy)return;
        let active=true;
        importCrmFacts().then(data=>{if(active)setCrm(data);},()=>{if(active)setCrmFailed(true);});
        return ()=>{active=false;};
    },[accepted,importCrmFacts,crm,crmFailed,busy]);
    useEffect(()=>{
        if(!snapshot||!accepted)return;
        let active=true;
        signatureOf(snapshot).then(value=>{if(active)setVerified(value===accepted?snapshot:"");}).catch(()=>{if(active)setVerified("");});
        return ()=>{active=false;};
    },[snapshot,accepted]);
    async function check(acceptAll=false) {
        if(!draft||locked)return;
        setBusy("check");
        setFeedback(undefined);
        try {
            let current=reviewed;
            if(importCrmFacts){
                try{
                    const latest=await importCrmFacts();
                    setCrm(latest);
                    setCrmFailed(false);
                    current={...reviewed,...latest};
                }catch{setCrmFailed(true);return;}
            }
            const result=review(draft,current);
            const next=reviewSnapshot(draft,current,result);
            if(result.length&&(!acceptAll||JSON.stringify(result)!==JSON.stringify(issues))){
                setFeedback({snapshot:next,text:acceptAll?"Os avisos mudaram com a atualização do CRM. Confirma a nova lista.":"Verificação concluída. Podes exportar sem rever os avisos."});
                return;
            }
            const signature=await signatureOf(next);
            const response=await studioFetch(client,"/api/generate-itinerary",{
                method:"POST",headers:{"Content-Type":"application/json"},
                body:JSON.stringify({operation:"accept-review",draftId:id,signature}),
            });
            if(!response.ok||(await response.json()).accepted!==signature)throw new Error();
            setAccepted(signature);
            setVerified(next);
            setShowIssues(false);
        }catch{setFeedback({snapshot,text:"Não foi possível guardar a validação. Podes exportar e tentar novamente mais tarde."});}
        finally{setBusy("");}
    }
    const [edited, setEdited] = useState<string[]>([]);
    const [preview, setPreview] = useState<{url:string;blob:Blob;title:string} | null>(null);
    const [archiveChoices,setArchiveChoices] = useState<{id:string;title:string}[] | null>(null);
    const [archiveTrip,setArchiveTrip] = useState("");
    const [archivedPreview, setArchivedPreview] = useState<Blob | null>(null);
    const [pendingArchive, setPendingArchive] = useState<ItineraryPdfPending | null>(null);
    const workspace=useRef<HTMLDivElement>(null);
    const toolbar=useRef<HTMLDivElement>(null);
    useEffect(()=>{
        if(!toolbar.current||typeof ResizeObserver==="undefined")return;
        const observer=new ResizeObserver(([entry])=>{
            const h=entry.target.getBoundingClientRect().height;
            workspace.current?.style.setProperty("--tools",Math.ceil(h+12)+"px");
        });
        observer.observe(toolbar.current);
        return ()=>observer.disconnect();
    },[]);
    function jump(anchor:string){
        window.requestAnimationFrame?.(()=>{
            const node=workspace.current?.querySelector<HTMLElement>('[data-jump="'+anchor+'"]')??
                workspace.current?.querySelector<HTMLElement>('[data-jump="preparation"]');
            if(!node)return;
            for(let el:HTMLElement|null=node;el;el=el.parentElement){
                if(el.tagName==="DETAILS")(el as HTMLDetailsElement).open=true;
            }
            node.scrollIntoView?.({block:"start"});
        });
    }
    const destinations = useRef<HTMLTextAreaElement>(null);
    const deleting = useRef(false);
    const previewUrl = preview?.url;
    useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
    useEffect(() => {
        onDirty(dirty || factsDirty || Boolean(pendingArchive));
        if (!dirty && !factsDirty && !pendingArchive) return;
        const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty, factsDirty, onDirty, pendingArchive]);

    useEffect(() => {
        const controller = new AbortController();
        const open = async () => {
            try {
                const response = await studioFetch(client, "/api/generate-itinerary", {
                    method:"POST", headers:{"Content-Type":"application/json"}, signal:controller.signal,
                    body:JSON.stringify({operation:"load",draftId:id}),
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || "Não foi possível abrir o rascunho.");
                if (!controller.signal.aborted) { setDraft(result.draft);setAccepted(result.accepted??""); setLoaded(true); }
            } catch (error) {
                if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "Não foi possível abrir o rascunho.");
            }
        };
        void open();
        return () => controller.abort();
    }, [client, id, loadAttempt]);

    async function deleteItinerary() {
        if (!deletion || locked || deleting.current) return;
        const name = draft?.itinerary.title || title;
        const changes = dirty || factsDirty ? " As alterações por guardar também serão perdidas." : "";
        if (!window.confirm(`Apagar definitivamente o roteiro «${name}» e os dados revistos?${changes} A viagem no CRM, os ficheiros de origem e os PDFs já guardados não são apagados.`)) return;
        deleting.current = true;
        setBusy("delete");
        setMessage("");
        try {
            const response = await studioFetch(client, "/api/itinerary-delete", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...deletion.target, confirmed: true }),
            });
            const result = await response.json().catch(() => null);
            if (!response.ok || result?.deleted !== true) throw new Error(result?.error || "Não foi possível apagar o roteiro.");
            setDirty(false);
            setFactsDirty(false);
            setPendingArchive(null);
            deletion.onDeleted();
        } catch (error) {
            deleting.current = false;
            setBusy("");
            setMessage(error instanceof Error ? error.message : "Não foi possível apagar o roteiro.");
        }
    }

    async function translateGuide(source:ItineraryDraft,lang:string,inspect=false,correction?:{key:string;values:string[]}){
        setBusy("translate");setMessage("");setPreview(null);
        cancelTranslation.current=false;
        try{
            let last=-1;
            for(;;){
                const response=await studioFetch(client,"/api/generate-itinerary",{
                    method:"POST",headers:{"Content-Type":"application/json"},
                    body:JSON.stringify({operation:inspect?"inspect-language":"translate-guide",draftId:id,draft:source,language:lang,correction})
                });
                const result=await response.json();
                if(!response.ok||!Number.isInteger(result.done)||result.done<=last||result.done>result.total)
                    throw new Error(result.error||"Não foi possível concluir a tradução.");
                setPendingTexts(result.pending??[]);
                setResuming(result.done>0);
                if(result.done===result.total){
                    setReadyLang(lang);
                    setProgress(languages[lang]+" · tradução guardada. O editor mantém o original em português.");
                    return;
                }
                last=result.done;
                setProgress(last+" de "+result.total+" textos guardados");
                if(inspect||correction||cancelTranslation.current)return;
            }
        }catch(e){setMessage(e instanceof Error?e.message:"Tradução interrompida. Podes retomar.");}
        finally{setBusy("");}
    }
    function picker(initial:boolean){
        return <label className="flex flex-wrap items-center gap-2 text-sm">{initial?"Idioma do novo guia":"Idioma de exportação"}
            <select className={buttonClass} disabled={locked||Boolean(pendingArchive)} value={language} onChange={event=>{
                const next=event.target.value;
                setLanguage(next);setPreview(null);setProgress("");setPendingTexts([]);setResuming(false);setMessage("");setReadyLang("pt-PT");
                if(draft&&next!=="pt-PT"&&!initial)void translateGuide(draft,next,true);
            }}>{Object.entries(languages).map(([code,name])=><option key={code} value={code}>{name}</option>)}</select>
            {initial&&language!=="pt-PT"&&<span>O original é gerado em português e a tradução começa no fim.</span>}
        </label>;
    }

    function download(url:string,extension:string){
        const link=document.createElement("a");
        link.href=url;
        link.download="Roteiro_"+safeName+extension;
        link.click();
    }
    async function operate(operation: "save" | "preview" | "word" | "mobile", intent:"view"|"download"|"nas"="view") {
        if(operation==="preview"&&preview){
            if(intent==="download")download(preview.url,".pdf");
            else if(intent==="nas")await archive();
            else jump("preview");
            return;
        }
        setBusy(operation);
        setMessage("");
        try {
            const response = await studioFetch(client, "/api/generate-itinerary", {
                method:"POST", headers:{"Content-Type":"application/json"},
                body:JSON.stringify({operation,draftId:id,draft,language}),
            });
            if (!response.ok) {
                const result = await response.json().catch(() => ({}));
                throw new Error(result.error || "Não foi possível continuar.");
            }
            if (operation === "preview" || operation === "word" || operation==="mobile") {
                const omitted=response.headers.get("X-Days-Without-Photo");
                const failed=response.headers.get("X-Missing-Selection");
                setMessage([failed&&"Fotografias escolhidas indisponíveis · "+failed.split(",").map(n=>n==="0"?"capa":"dia "+n).join(", ")+". Escolhe outra opção.",
                    omitted?"Dias sem fotografia · "+omitted.split(",").join(", ")+". Podes escolher imagens no editor de cada dia.":""
                ].filter(Boolean).join(" "));
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                if(operation==="preview"){
                    const pdf={url,blob,title:(draft?.itinerary.title || title)+suffix};
                    setPreview(pdf);
                    if(intent==="download")download(url,".pdf");
                    else if(intent==="nas")await archive(pdf);
                    else jump("preview");
                }else{
                    download(url,operation==="mobile"?".html":".docx");
                    window.setTimeout(() => URL.revokeObjectURL(url),30_000);
                }
                return;
            }
            const result = await response.json();
            setDraft(result.draft);
            setDirty(false);
            setEdited([]);
            setMessage("Rascunho guardado.");
        } catch (error) {
            setMessage(error instanceof Error ? error.message : "Não foi possível continuar.");
        } finally {
            setBusy("");
        }
    }

    async function loadArchiveChoices() {
        setBusy("archive-list");
        setMessage("");
        try {
            const response = await studioFetch(client,"/api/crm/reservation-flow?archive_trips=1",{});
            const result = await response.json();
            if (!response.ok || !Array.isArray(result.trips)) throw new Error(result.error || "Não foi possível consultar as viagens.");
            setArchiveChoices(result.trips);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : "Não foi possível consultar as viagens.");
        } finally { setBusy(""); }
    }

    async function archive(pdf=preview) {
        const archiveTripId = pendingArchive?.tripId || tripId || archiveTrip;
        const blob = pendingArchive?.preview ?? pdf?.blob;
        if (!archiveTripId || !blob || busy) return;
        setBusy("archive");
        setMessage("");
        try {
            const stored = await archiveItineraryPdf((path, init) => studioFetch(client,path,init??{}),archiveTripId,blob,pdf?.title||title,pendingArchive);
            setPendingArchive(null);
            setArchivedPreview(blob);
            setMessage("Cópia guardada no NAS e nos documentos da viagem: " + stored.file_name + ".");
        } catch (error) {
            if (error instanceof ItineraryPdfAssociationError) setPendingArchive(error.pending);
            setMessage(error instanceof Error ? error.message : "Não foi possível guardar a cópia no NAS.");
        } finally {
            setBusy("");
        }
    }

    function update(value: ItineraryDraft) {
        qualityRequest.current?.abort();
        setDraft(value);
        setReadyLang("pt-PT");setProgress("");setPendingTexts([]);setResuming(false);
        setPreview(null);
        setMessage("");
        setDirty(true);
        setEdited(previous => previous.includes(section) ? previous : [...previous,section]);
    }

    const bases=useMemo(()=>draft?[...new Set(mapLegs(draft.itinerary,draft.stays).filter(l=>!l.excursion).map(l=>l.label))]:[],[draft]);
    const visits=draft?.itinerary.mapVisits??[];
    const requests=(reviewed?.obrigatorios??"").split("\n").map(mapPlace).filter(p=>p&&p.length<=80&&
        !bases.some(b=>norm(b)===norm(p))&&!visits.some(v=>norm(mapPlace(v.place))===norm(p)));
    const setVisits=(mapVisits:typeof visits)=>{
        if(draft)update({...draft,itinerary:{...draft.itinerary,mapVisits}});
    };
    const choices=draft?excursionDays(draft,base):[];
    const pick=choices.find(c=>String(c.index)===chosen)??choices[0];
    const remaining=visits.filter((v,i)=>i!==editingVisit&&norm(mapPlace(v.place))!==norm(target));
    function resetVisit(){
        setPlace("");setChosen("");setEditingVisit(null);setTripIndex(null);setSuggestion(null);
    }
    const index = Number(section);
    const day = draft?.itinerary.days[index];
    const updateDay = (patch: Partial<NonNullable<typeof day>>) => {
        if (!draft) return;
        update({ ...draft, itinerary: { ...draft.itinerary,
            days: draft.itinerary.days.map((item, i) => i === index ? { ...item, ...patch } : item) } });
    };
    const slot=day?index+1:0;
    const updatePhoto = (slot: number, value: string,pin="") => {
        if (!draft) return;
        const photoPins=draft.photoQueries.map((_,i)=>i===slot?pin:draft.photoPins?.[i]??"");
        update({ ...draft, photoPins,photoQueries: draft.photoQueries.map((query, i) => i === slot ? value : query) });
        setGallery(null);
    };
    async function findPhotos(){
        if(!draft||locked)return;
        setBusy("photos");setMessage("");setGallery(null);
        try{
            const response=await studioFetch(client,"/api/generate-itinerary",{method:"POST",headers:{"Content-Type":"application/json"},
                body:JSON.stringify({operation:"photo-options",query:draft.photoQueries[slot],cover:slot===0})});
            const data=await response.json();
            if(!response.ok)throw new Error(data.error||"Pesquisa indisponível.");
            setGallery(data.options);
        }catch(error){setMessage(error instanceof Error?error.message:"Pesquisa indisponível.");}
        finally{setBusy("");}
    }
    const lines = (value: string) => value.split("\n");
    const suffix=language==="pt-PT"?"":"_"+language;
    const safeName = (draft?.itinerary.title || title).replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 80)+suffix;

    const sections = useMemo(() => [
        {key:"cover",label:"Capa e informações",detail:"Introdução e dicas"},
        {key:"stays",label:"Alojamentos",detail:"Hotéis e datas"},
        ...(draft?.itinerary.days??[]).map((item,i) => ({key:String(i),label:`Dia ${item.number} · ${item.title || item.base || "Sem título"}`,
            detail:[item.date ? item.date.slice(8,10)+"/"+item.date.slice(5,7) : "",item.base].filter(Boolean).join(" · ")})),
    ], [draft]);
    async function planVisit(){
        if(!draft||!pick||locked||!checkPlace?.km||factsDirty)return;
        setBusy("revise");setMessage("");
        try{
            const r=await studioFetch(client,"/api/generate-itinerary",{method:"POST",headers:{"Content-Type":"application/json"},
                body:JSON.stringify({operation:"revise",draftId:id,draft,index:pick.index,scope:"excursion",instructions:target,notes})});
            const data=await r.json();
            if(!r.ok||!data.day||data.date!==pick.day.date||data.day.excursions?.[0]!==target)
                throw new Error(data.error||"Não foi possível validar a proposta.");
            setSuggestion({...pick.day,...data.day});setTripIndex(pick.index);
        }catch(e){setMessage(e instanceof Error?e.message:"Não foi possível preparar a excursão.");}
        finally{setBusy("");}
    }
    async function propose() {
        if(!draft||!day||day.locked||locked||factsDirty)return;
        setBusy("revise");
        setMessage("");
        try {
            const response=await studioFetch(client,"/api/generate-itinerary",{method:"POST",headers:{"Content-Type":"application/json"},
                body:JSON.stringify({operation:"revise",draftId:id,draft,index,scope,instructions:requestText,notes})});
            const data=await response.json();
            if(!response.ok||!data.day||data.date!==day.date)throw new Error(data.error||"Sugestão inválida.");
            setSuggestion({...day,...data.day});
        }catch(reason){setMessage(reason instanceof Error?reason.message:"Não foi possível obter uma alternativa.");}
        finally{setBusy("");}
    }
    function selectSection(key: string,anchor="editor") {
        if(suggestion||busy==="revise"||busy==="photos")return;
        setGallery(null);
        setRequestText("");
        setSection(key);
        jump(anchor);
    }
    const pdfSaved=Boolean(preview&&archivedPreview===preview.blob);
    const needsTrip=!tripId&&!archiveTrip&&!pendingArchive;
    const links=[
        ["Capa","cover","editor",BookOpen],["Alojamentos","stays","editor",BedDouble],
        ["Destinos","cover","destinations",MapPin],["Excursões","cover","visits",Compass],
        ["Mapa","cover","map",MapIcon],["Foto de capa","cover","coverPhoto",Camera],
        ["Dicas","cover","tips",Lightbulb],["Assistência","cover","support",BookOpen],
    ] as const;
    return <div ref={workspace} className="space-y-3 [--tools:12px] [&_[data-jump]]:scroll-mt-3 lg:[&_[data-jump]]:scroll-mt-[var(--tools)]">
        <header className="flex flex-wrap items-center gap-2">
            <h1 className="min-w-0 flex-1 basis-64 break-words text-xl font-bold">{draft?.itinerary.title || title}</h1>
            {deletion&&<button type="button" className="inline-flex items-center gap-1 px-2 py-2 text-xs hover:text-red-500" disabled={locked||Boolean(pendingArchive)} onClick={()=>void deleteItinerary()}>
                <Trash2 size={14}/>{busy==="delete"?"A apagar roteiro…":"Apagar roteiro"}
            </button>}
        </header>
        <div ref={toolbar} className="empty:hidden rounded-xl border border-slate-400/35 bg-[var(--card-bg-color,Canvas)] shadow-sm lg:sticky lg:top-0 lg:z-10 lg:max-h-[38vh] lg:overflow-auto">
            {draft&&<>
            <div className="flex flex-wrap items-center gap-2 p-2.5">
                <button type="button" className={actionClass+" bg-orange-700 text-white"} disabled={locked||!dirty} onClick={()=>void operate("save")}><Save/>Guardar rascunho</button>
                <button type="button" className={actionClass} disabled={locked||factsDirty||reviewed===undefined} onClick={()=>void check()}>
                    <ClipboardCheck/>{busy==="check"?"A validar…":"Validar roteiro"}
                </button>
                {assessment?.issues?.length?
                    <button type="button" className={actionClass+" border-orange-500"} aria-expanded={showQuality}
                        onClick={()=>{setShowQuality(!showQuality);if(!showQuality)jump("quality");}}>
                        <WandSparkles/>Sugestões da IA ({assessment.issues.length})
                    </button>:
                    <button type="button" className={actionClass} disabled={locked||factsDirty||reviewed===undefined||pendingReview}
                        onClick={()=>void checkQuality(draft)}>
                        <WandSparkles/>{pendingReview?"A rever…":assessment?"Repetir revisão por IA":"Rever roteiro com IA"}
                    </button>}
                {validated&&<span role="status" className="rounded-full bg-emerald-500/15 px-2 py-1 text-sm font-medium">Roteiro validado ✓</span>}
                {issues.length>0&&<>
                    <button type="button" className={actionClass} aria-expanded={showIssues} onClick={()=>{setShowIssues(!showIssues);if(!showIssues)jump("review");}}>
                        {showIssues?"Fechar avisos":validated?"Avisos aceites":"Ver avisos"} ({issues.length})
                    </button>
                    {!validated&&important>0&&<span className="text-xs font-medium">{important===1?"1 importante":important+" importantes"}</span>}
                    {!validated&&<button type="button" className={actionClass} disabled={locked||factsDirty||reviewed===undefined} onClick={()=>void check(true)}>Aceitar todos</button>}
                </>}
                <span className="text-xs opacity-80">{dirty?"Alterações por guardar":"Rascunho guardado"} · {draft.itinerary.days.length} dias</span>
                <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto">
                    <Languages size={17}/>{picker(false)}
                    <button type="button" className={actionClass+(needsTranslation?" border-orange-500":"")} disabled={locked||!needsTranslation}
                        onClick={()=>void translateGuide(draft,language)}>{busy==="translate"?"A preparar…":resuming&&needsTranslation?"Retomar tradução":"Traduzir roteiro"}</button>
                    {busy==="translate"&&<button type="button" className={actionClass} onClick={()=>{cancelTranslation.current=true;setProgress("A concluir a parte em curso…");}}>Pausar</button>}
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-400/25 bg-slate-400/5 p-2.5">
                <span className={groupLabel+" mr-2"}>Exportar · {languages[language]}</span>
                <button type="button" className={actionClass} disabled={locked||needsTranslation} onClick={()=>void operate("preview")}><Eye/>Pré-visualizar PDF</button>
                <button type="button" className={actionClass} disabled={locked||needsTranslation} onClick={()=>void operate("preview","download")}><FileDown/>Descarregar PDF</button>
                <button type="button" className={actionClass} disabled={locked||needsTranslation} onClick={()=>void operate("word")}><FileText/>Descarregar Word</button>
                <button type="button" className={actionClass} disabled={locked||needsTranslation} onClick={()=>void operate("mobile")}><Smartphone/>Guia móvel · HTML</button>
                {!tripId&&archiveChoices&&!pendingArchive&&!pdfSaved&&<select aria-label="Viagem para guardar no NAS" className={actionClass+" max-w-full sm:max-w-52"} value={archiveTrip} disabled={locked} onChange={event=>setArchiveTrip(event.target.value)}>
                    <option value="">{archiveChoices.length?"Selecionar viagem…":"Sem viagens disponíveis"}</option>
                    {archiveChoices.map(choice=><option key={choice.id} value={choice.id}>{choice.title}</option>)}
                </select>}
                <button type="button" className={actionClass} disabled={locked||(!pendingArchive&&(needsTranslation||pdfSaved||(needsTrip&&Boolean(archiveChoices?.length))))}
                    onClick={()=>{if(pendingArchive)void archive();else if(needsTrip)void loadArchiveChoices();else void operate("preview","nas");}}>
                    <HardDrive/>{pendingArchive?"Concluir ligação ao CRM":pdfSaved?"PDF guardado no NAS":needsTrip?"Escolher viagem para guardar no NAS":"Guardar PDF no NAS"}</button>
            </div>
            {(progress||needsTranslation)&&<div className="px-3 py-2 text-sm">
                <span aria-live="polite">{progress}</span>
                {needsTranslation&&busy!=="translate"&&<span> · Conclui a tradução ou escolhe Português para exportar.</span>}
                {needsTranslation&&pendingTexts.length>0&&<details className="w-full">
                    <summary className="cursor-pointer underline">Rever textos em falta</summary>
                    <div className="max-h-[32vh] space-y-3 overflow-auto py-2">
                        <p>Traduz apenas os campos editáveis para {languages[language]}. Os valores fixos são preservados. Guardar aqui não usa IA.</p>
                        {pendingTexts.map(({key,parts})=><div key={language+key} className="space-y-2 border-t border-slate-400/30 pt-2">
                            <p className="break-words">{parts.map(part=>part.text).join("")}</p>
                            <div className="flex flex-wrap items-center gap-1">
                                {parts.map(({edit,text},i)=>edit?<input key={i} data-fragment="" className={buttonClass+" grow"} disabled={locked} aria-label={"Traduzir "+text} placeholder={text}/>:<strong className="whitespace-pre-wrap break-all" key={i}>{text}</strong>)}
                                <button type="button" className={buttonClass} disabled={locked} onClick={event=>{
                                    const values=Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLInputElement>("input[data-fragment]"),field=>field.value);
                                    void translateGuide(draft,language,false,{key,values});
                                }}>Guardar tradução</button>
                            </div>
                        </div>)}
                    </div>
                </details>}
            </div>}
            </>}
            {assessment&&<p role="status" className="px-3 py-1 text-sm">
                {assessment.error??assessment.waiting??(pendingReview?"A IA está a rever o programa. Podes continuar.":assessment.issues?.length?
                    "Revê as sugestões da IA antes de enviares o guia.":"A IA não encontrou sugestões. Confirma os horários nas fontes oficiais.")}
            </p>}
            {draft&&factsDirty&&<p className="px-3 py-1 text-sm">Guarda os dados revistos para validar.</p>}
            {crmFailed&&<p role="status" className="px-3 py-1 text-sm">Não foi possível comparar com o CRM. Podes voltar a validar ou exportar.</p>}
            {feedback?.snapshot===snapshot&&!factsDirty&&<p role="status" className="px-3 py-1 text-sm">{feedback.text}</p>}
            {message && <p className="px-3 py-2 text-sm" role="status">{message}</p>}
            {draft && message.includes("→ Destinos") && <button type="button" className={buttonClass} disabled={locked}
                onClick={()=>{
                    selectSection("cover");
                    requestAnimationFrame(()=>{
                        const field = destinations.current;
                        if (!field) return;
                        field.focus({preventScroll:true});
                        field.scrollIntoView({block:"center"});
                    });
                }}>Ver destinos na capa</button>}
            {busy&&busy!=="translate"&&<p className="px-3 py-1 text-sm" role="status">A preparar a operação…</p>}
        </div>
        {!loaded && (message ? <button className={buttonClass} onClick={() => {setMessage("");setLoadAttempt(v=>v+1);}}>Tentar abrir novamente</button> : <p role="status">A carregar rascunho…</p>)}
        {showIssues&&draft&&<div data-jump="review" className="space-y-2 rounded-xl border border-slate-400/40 p-4">
            <h2 className="font-bold">Avisos do roteiro</h2>
            <p className="text-sm">A revisão é opcional. Aceitar os avisos mantém o conteúdo como está.</p>
            {issues.length===0&&<p>Não foram detetadas inconsistências automáticas.</p>}
            <div className="max-h-72 overflow-auto">
                {[true,false].map(priority=>{
                    const group=issues.filter(issue=>issue.important===priority);
                    return group.length>0&&<div key={String(priority)}>
                        <h3 className={"rounded px-2 py-1 text-sm font-semibold "+(priority?"bg-amber-500/15":"bg-slate-400/15")}>{priority?"Importantes":"Informativos"} ({group.length})</h3>
                        {group.map((issue,i)=><button type="button" disabled={locked} key={i} className="block w-full border-b border-slate-400/30 px-2 py-2 text-left text-sm underline" onClick={()=>selectSection(issue.section)}>{issue.message}</button>)}
                    </div>;
                })}
            </div>
        </div>}
        {draft&&showQuality&&Boolean(assessment?.issues?.length)&&<section data-jump="quality" className="space-y-3 rounded-xl border border-slate-400/30 p-4 text-sm">
            <h2 className="font-semibold">Sugestões da IA</h2>
            <p>As sugestões são apenas para ti. Confirma os horários e as reservas nas fontes oficiais.</p>
            {assessment?.issues?.map(({day,problem,suggestion},i)=><div key={i} className="flex flex-wrap items-start gap-3 border-t border-slate-400/25 pt-2">
                <button type="button" className={actionClass} disabled={locked} onClick={()=>selectSection(String(day-1))}>Dia {day} →</button>
                <div className="min-w-0 flex-1 break-words"><p className="font-medium">{problem}</p><p>{suggestion}</p></div>
            </div>)}
            <button type="button" className={actionClass} disabled={locked} onClick={()=>void checkQuality(draft)}>Repetir revisão por IA</button>
        </section>}
        {loaded&&<div className="flex flex-wrap items-center gap-1.5">
            <span className={groupLabel+" mr-2"}>Preparação</span>
            {([["facts","Dados da viagem",CalendarDays],["generate","Gerar roteiro",WandSparkles],["health","Estado da IA",Activity]] as const).map(([anchor,label,Icon])=>
                <button key={anchor} type="button" className={actionClass} onClick={()=>jump(anchor)}><Icon/>{label}</button>)}
        </div>}
        {loaded && <ItineraryGenerationSteps onGoToEditor={()=>jump("editor")} languagePicker={picker(true)} onReviewedFacts={setReviewed} protectedDraft={draft?.itinerary.days.some(d=>d.locked)} id={id} title={title} notes={notes} source={source} importCrmFacts={importCrmFacts}
            noSourceMessage={noSourceMessage} allowGeneration={!tripId || Boolean(importCrmFacts)} hasDraft={Boolean(draft)} outerBusy={Boolean(busy||suggestion)} onFactsDirty={setFactsDirty} onBusy={setGenerationBusy}
            onDraft={(value,fresh)=>{if(fresh)void checkQuality(value);setReadyLang("pt-PT");setProgress("");setPendingTexts([]);setResuming(false);if(language!=="pt-PT")void translateGuide(value,language);setDraft(value);setDirty(true);setEdited([]);setPreview(null);setSection("cover");setMessage("");jump("editor");}}/>}
        {draft && <div className="grid items-start gap-4 lg:grid-cols-[minmax(13rem,18rem)_minmax(0,1fr)]">
            <nav aria-label="Secções do roteiro" className="min-w-0 space-y-3 rounded-xl border border-slate-400/30 p-3 lg:sticky lg:top-[var(--tools)] lg:max-h-[calc(100vh-var(--tools)-6rem)] lg:overflow-auto">
                <h2 className={groupLabel}>Viagem</h2>
                <div className="grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-2">
                    {links.map(([label,key,anchor,Icon])=><button type="button" key={label} disabled={Boolean(suggestion)} className="flex min-h-9 items-center gap-1.5 rounded-md bg-slate-400/10 px-2 text-left text-sm hover:bg-orange-500/15" onClick={()=>selectSection(key,anchor)}>
                        <Icon className="size-4 shrink-0"/>{label}{anchor==="editor"&&edited.includes(key)?" •":""}
                    </button>)}
                </div>
                <h2 className={groupLabel}>Programa por dia</h2>
                <select aria-label="Ir para o dia ou secção" className={fieldClass+" lg:hidden"} disabled={Boolean(suggestion)} value={section} onChange={event=>selectSection(event.target.value)}>
                    {sections.map(item=><option key={item.key} value={item.key}>{item.label}</option>)}
                </select>
                <div className="grid grid-cols-6 gap-1 sm:grid-cols-10 lg:grid-cols-6">
                    {draft.itinerary.days.map((d,i)=><button type="button" key={i} title={sections[i+2].label+" · "+sections[i+2].detail} aria-label={sections[i+2].label}
                        aria-current={index===i?"step":undefined} disabled={Boolean(suggestion)}
                        className={"min-h-9 rounded-md border text-sm font-medium "+(index===i?"border-orange-700 bg-orange-700 text-white":"border-slate-400/30 hover:border-orange-500")}
                        onClick={()=>selectSection(String(i))}>{d.number}{edited.includes(String(i))?"•":""}</button>)}
                </div>
                <div className="hidden border-t border-slate-400/30 pt-2 lg:block">
                    {sections.slice(2).map(item=><button type="button" key={item.key} disabled={Boolean(suggestion)}
                        className={"block w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-orange-500/10 "+(section===item.key?"bg-orange-500/15":"")}
                        onClick={()=>selectSection(item.key)}>
                        <span className="block font-medium">{item.label}</span>
                        <span className="block text-xs opacity-70">{item.detail}</span>
                    </button>)}
                </div>
            </nav>
            <div data-jump="editor" className="min-w-0 rounded-xl border border-slate-400/30 p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xl font-bold">{sections.find(item=>item.key===section)?.label}</h2>
                    {day&&<div className="flex gap-1">
                        <button type="button" className={actionClass} disabled={index===0||locked} onClick={()=>selectSection(String(index-1))}><ChevronLeft/>Anterior</button>
                        <button type="button" className={actionClass} disabled={index===draft.itinerary.days.length-1||locked} onClick={()=>selectSection(String(index+1))}>Seguinte<ChevronRight/></button>
                    </div>}
                </div>
                {day&&<div className="mb-4 flex flex-wrap gap-1.5">
                    {Object.entries({editor:"Rever com IA",schedule:"Programa",excursions:"Excursões",tickets:"Bilhetes",transport:"Transportes",meals:"Refeições",photo:"Fotografia"}).map(([anchor,label])=>
                        <button type="button" key={anchor} className={actionClass+" bg-slate-400/5"} onClick={()=>jump(anchor)}>{label}</button>)}
                </div>}
                {day&&<div className="mb-4 space-y-3 rounded-xl border border-slate-400/40 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold">Rever só este dia</span>
                        <button type="button" className={buttonClass} disabled={locked} onClick={()=>updateDay({locked:!day.locked})}>{day.locked?"Desbloquear dia":"Proteger dia"}</button>
                    </div>
                    {!day.locked&&<fieldset disabled={locked||factsDirty||Boolean(tripId&&!importCrmFacts)} className="space-y-2">
                        <div className="flex flex-wrap gap-2">
                            <select aria-label="Parte a rever" className={fieldClass+" max-w-64"} value={scope} onChange={e=>setScope(e.target.value)}>
                            {Object.entries({day:"Programa do dia",morning:"Manhã",afternoon:"Tarde",evening:"Noite",alternatives:"Alternativas",lunch:"Almoço",dinner:"Jantar",order:"Otimizar ordem das visitas"}).map(([v,n])=><option key={v} value={v}>{n}</option>)}
                            </select>
                            <button type="button" className={buttonClass} onClick={()=>void propose()}>{busy==="revise"?"A preparar…":"Pedir alternativa"}</button>
                        </div>
                        <input aria-label="Preferências para a alternativa" className={fieldClass} value={requestText} maxLength={800} onChange={e=>setRequestText(e.target.value)} placeholder="Ex. incluir uma visita, evitar escadas ou trocar de bairro"/>
                        <p className="text-xs opacity-80">{factsDirty?"Guarda os dados da viagem antes de rever.":"Usa o Gemini. Podes comparar antes de aceitar. Os transportes e o alojamento mantêm-se."}</p>
                    </fieldset>}
                    {suggestion&&<div className="space-y-3">
                        <h3 className="font-bold">Proposta para o dia {day.number}</h3>
                        {(["title","overview","highlight","morning","lunch","afternoon","evening","dinner","alternatives","logistics"] as const).map(k=>{
                            const v=suggestion[k];
                            if(JSON.stringify(day[k])===JSON.stringify(v))return null;
                            return <p className="whitespace-pre-line text-sm" key={k}><strong>{{title:"Título",overview:"Ritmo",highlight:"Destaque",morning:"Manhã",lunch:"Almoço",afternoon:"Tarde",evening:"Noite",dinner:"Jantar",alternatives:"Alternativas",logistics:"Logística"}[k]} · </strong>{!v?"Sem sugestão":typeof v==="string"?v:Array.isArray(v)?v.join("\n"):[v.nome,v.porque,v.morada,v.preco].filter(Boolean).join(" · ")}</p>;
                        })}
                        <button type="button" className={buttonClass} onClick={()=>{updateDay(suggestion);setSuggestion(null);setRequestText("");}}>Aplicar ao rascunho</button>
                        <button type="button" className={buttonClass} onClick={()=>setSuggestion(null)}>Manter original</button>
                    </div>}
                </div>}
                {tripIndex!==null&&suggestion&&<div ref={comparison} className="scroll-mt-64 space-y-3 rounded-xl border border-orange-400 p-4">
                    <h3 className="font-bold">Dia {suggestion.number} · {suggestion.date} · {base} → {target} → {base}</h3>
                    <div className="grid gap-3 md:grid-cols-2">
                        {[draft.itinerary.days[tripIndex],suggestion].map((d,i)=><div key={i} className="space-y-2 rounded-lg bg-slate-400/10 p-3 text-sm">
                            <strong>{i?"Proposta":"Programa atual"} · {d.title}</strong>
                            <p>{d.overview} {d.highlight}</p>
                            {(["morning","lunch","afternoon","evening","dinner","alternatives","logistics"] as const).map(k=>{
                                const v=d[k];
                                return v&&(!Array.isArray(v)||v.length>0)?<div key={k}><b>{{morning:"Manhã",lunch:"Almoço",afternoon:"Tarde",evening:"Noite",dinner:"Jantar",alternatives:"Alternativas",logistics:"Logística"}[k]}</b>
                                    <p className="whitespace-pre-line">{typeof v==="string"?v:Array.isArray(v)?v.join("\n"):[v.nome,v.morada,v.porque,v.preco].filter(Boolean).join(" · ")}</p></div>:null;
                            })}
                            {d.transports?.map((t,j)=><p key={j}><b>{t.status?states[t.status]:"Transporte existente"} · {t.route}</b> {t.departure} {t.arrival} {t.duration} {t.price} {t.tips}</p>)}
                            <p>Fotografia · {i?target:draft.photoPins?.[tripIndex+1]?"Escolha manual":draft.photoQueries[tripIndex+1]||"Sem imagem"}</p>
                        </div>)}
                    </div>
                    <p className="text-sm">Confirma os transportes e as reservas. Ao aplicar, o mapa inclui a excursão e a pesquisa de fotografia deste dia passa para {target}. A escolha manual anterior será retirada.</p>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" className={buttonClass+" bg-orange-700 text-white"} onClick={()=>{
                            const replacement=applyExcursion(draft,tripIndex,suggestion,editingVisit);
                            if(replacement===draft){setMessage("O dia mudou. Pede uma nova proposta.");return;}
                            update(replacement);
                            setSection(String(tripIndex));setEdited(prev=>[...prev,String(tripIndex)]);
                            resetVisit();setMessage("Excursão aplicada ao dia "+suggestion.number+". Guarda o rascunho para manter as alterações.");
                        }}>Aplicar ao rascunho</button>
                        <button type="button" className={buttonClass} onClick={()=>{setTripIndex(null);setSuggestion(null);}}>Manter original</button>
                    </div>
                </div>}
                <fieldset className="min-w-0 space-y-4" disabled={locked||Boolean(day?.locked)}>
            {section === "cover" && <>
                <Field label="Título" value={draft.itinerary.title} onChange={title => update({ ...draft, itinerary: { ...draft.itinerary, title } })} />
                <Field label="Introdução" multiline value={draft.itinerary.introduction} onChange={introduction => update({ ...draft, itinerary: { ...draft.itinerary, introduction } })} />
                <Field anchor="destinations" label="Destinos (um por linha)" areaRef={destinations} multiline value={draft.itinerary.route.join("\n")} onChange={value => update({ ...draft, itinerary: { ...draft.itinerary, route: lines(value) } })} />
                <div className="space-y-2 rounded-lg border border-slate-400/40 p-3">
                    <h3 data-jump="visits" className="font-semibold">Excursões e zonas da cidade</h3>
                    <p className="text-sm opacity-80">Escolhe a base e o destino para comparar uma excursão com o programa atual. Também podes marcar apenas o mapa.</p>
                    {requests.length>0&&<div className="flex flex-wrap items-center gap-2 text-sm">Usar um pedido da viagem
                        {[...new Set(requests)].map(p=><button type="button" className={buttonClass} key={p} onClick={()=>{resetVisit();setPlace(p);setKind("excursion");}}>{p}</button>)}
                    </div>}
                    {visits.map((v,i)=><div key={i} className="flex items-center justify-between gap-2 text-sm">
                        <span>{v.kind==="local"?"Zona de ":"Excursão a partir de "}{v.base} · {mapPlace(v.place)}</span>
                        <div className="flex gap-2">
                            <button type="button" className={buttonClass} onClick={()=>{setEditingVisit(i);setKind(v.kind);setBase(v.base);setPlace(mapPlace(v.place));setChosen("");}}>{v.kind==="local"?"Editar":"Planear"}</button>
                            <button className={buttonClass} type="button" onClick={()=>{resetVisit();setVisits(visits.filter((_,j)=>i!==j));}}>Retirar</button>
                        </div>
                    </div>)}
                    <div className="grid items-end gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        <label className="text-sm">Tipo<select className={fieldClass} value={kind} onChange={e=>setKind(e.target.value==="local"?"local":"excursion")}>
                            <option value="excursion">Excursão</option><option value="local">Zona da cidade</option>
                        </select></label>
                        <label className="text-sm">Base<select className={fieldClass} value={base} onChange={e=>setBase(e.target.value)}>
                            <option value="">Escolher cidade</option>{bases.map(b=><option key={b} value={b}>{b}</option>)}
                        </select></label>
                        <label className="text-sm">Local<input className={fieldClass} value={place} maxLength={80} onChange={e=>setPlace(e.target.value)}/></label>
                    </div>
                    {editingVisit!==null&&<button type="button" className="text-sm underline" onClick={resetVisit}>Cancelar edição de {mapPlace(visits[editingVisit]?.place??"")}</button>}
                    {kind==="excursion"&&target&&base&&<div className="space-y-2 text-sm" aria-live="polite">
                        {!checkPlace?"A verificar destino…":checkPlace.km?<p>{target} {checkPlace.country} · cerca de {checkPlace.km} km em linha reta desde {base}. {checkPlace.km>250?"Confirma se a ida e volta é viável num dia.":""}</p>:<p>{checkPlace.error||"Não foi possível confirmar o local."}</p>}
                        {checkPlace?.options?.map(name=><button key={name} type="button" className={buttonClass} onClick={()=>setPlace(name)}>Usar {name}</button>)}
                        {Boolean(checkPlace?.km)&&(!pick?<p>Sem dia completo disponível nesta base. Verifica dias protegidos, reservas, excursões e dias de trânsito.</p>:<>
                            <label>Dia da excursão<select className={fieldClass} value={pick.index} onChange={e=>setChosen(e.target.value)}>
                                {choices.map(({day:d,index:i},j)=><option key={i} value={i}>{j===0?"Sugestão · ":""}Dia {d.number} · {d.date} · {d.title}</option>)}
                            </select></label>
                            <p>{pick===choices[0]?pick.reason+" · ":""}Só o programa deste dia será revisto. Compara antes de aplicar.</p>
                            {factsDirty?<p>Guarda primeiro os dados da viagem.</p>:<button className={buttonClass+" bg-orange-700 text-white"} type="button" onClick={()=>void planVisit()}>{busy==="revise"?"A preparar…":"Propor excursão com Gemini"}</button>}
                        </>)}
                    </div>}
                    <button className={buttonClass} type="button" disabled={!bases.includes(base)||!target||norm(target)===norm(base)||remaining.length>=48||kind==="excursion"&&!checkPlace?.km}
                        onClick={()=>{setVisits([...remaining,{kind,base,place:target}]);resetVisit();}}>{kind==="local"?"Agrupar na cidade":"Só no mapa · sem alterar o programa"}</button>
                </div>
                <details data-jump="map" className="rounded-lg border border-slate-400/40 p-3">
                    <summary className="cursor-pointer font-medium">Coordenadas do mapa</summary>
                    <Field label="Só quando um destino não for reconhecido: Destino | latitude, longitude (ponto decimal)" multiline
                        value={draft.mapCoordinates ?? ""} onChange={mapCoordinates => update({ ...draft, mapCoordinates })} />
                    <p className="text-sm opacity-75">Usa o mesmo nome que escreveste em Destinos. Ex.: Miyajima | 34.278, 132.306.</p>
                </details>
                <Field anchor="tips" label="Dicas práticas (uma por linha)" multiline value={draft.itinerary.tips.join("\n")} onChange={value => update({ ...draft, itinerary: { ...draft.itinerary, tips: lines(value) } })} />
                <button type="button" className={buttonClass} onClick={()=>update({...draft,itinerary:{...draft.itinerary,tips:uniqueTips(draft.itinerary.tips)}})}>Remover dicas repetidas</button>
                <Field anchor="support" label="Contactos e assistência para o viajante" multiline value={draft.itinerary.support??""} onChange={support=>update({...draft,itinerary:{...draft.itinerary,support}})}/>
                <p className="text-sm">Percurso na exportação · {routeSummary(draft.itinerary,draft.stays," → ")}</p>
                <Field anchor="coverPhoto" label="Paisagem da capa (nome do local em inglês)" value={draft.photoQueries[0]} onChange={value => updatePhoto(0, value)} />
            </>}
            {section === "stays" && <>
                {draft.stays.map((stay, i) => <div className="grid gap-2 rounded border border-gray-500/40 p-3 sm:grid-cols-2" key={i}>
                    <Field label="Alojamento" value={stay.nome} onChange={nome => update({ ...draft, stays: draft.stays.map((item, j) => i === j ? { ...item, nome } : item) })} />
                    <div className="grid grid-cols-2 gap-2">
                        {(["entrada", "saida"] as const).map(key => <Field key={key} label={key === "entrada" ? "Entrada" : "Saída"} type="date" value={stay[key]}
                            onChange={value => update({ ...draft, stays: draft.stays.map((item, j) => i === j ? { ...item, [key]: value } : item) })} />)}
                    </div>
                    <button className={buttonClass + " justify-self-start"} onClick={() => update({ ...draft, stays: draft.stays.filter((_, j) => i !== j) })}>Retirar alojamento</button>
                </div>)}
                <button className={buttonClass} onClick={() => update({ ...draft, stays: [...draft.stays, { nome: "", entrada: "", saida: "" }] })}>Adicionar alojamento</button>
            </>}
            {day && <>
                <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Título do dia" value={day.title} onChange={title => updateDay({ title })} />
                    <Field label="Base ou percurso" value={day.base} onChange={base => updateDay({ base })} />
                </div>
                <Field anchor="excursions" label="Excursões com regresso à base (uma cidade por linha)" multiline value={(day.excursions??[]).join("\n")} onChange={value=>updateDay({excursions:lines(value)})}/>
                <Field label="Saída, esforço e regresso estimados" value={day.overview??""} onChange={overview=>updateDay({overview})}/>
                <Field anchor="tickets" label="Link de bilhetes do dia (HTTPS)" value={day.tickets??""} onChange={tickets=>updateDay({tickets})}/>
                <Field anchor="schedule" label="Destaque" multiline value={day.highlight} onChange={highlight => updateDay({ highlight })} />
                {([["morning", "Manhã"], ["afternoon", "Tarde"], ["evening", "Noite"], ["alternatives", "Alternativas"]] as const).map(([key, label]) =>
                    <Field key={key} label={label + " (uma atividade por linha)"} multiline value={day[key].join("\n")} onChange={value => updateDay({ [key]: lines(value) })} />)}
                <div className="space-y-3 rounded border border-gray-500/40 p-3">
                    <h3 data-jump="transport" className="font-semibold">Transportes do dia</h3>
                    {(day.transports ?? []).map((segment, i) => <div key={i} className="grid gap-2 rounded border border-gray-500/40 p-3">
                        <label>Estado<select value={segment.status??"suggested"} className={fieldClass} onChange={e=>updateDay({transports:day.transports?.map((t,j)=>i===j?{...t,status:e.target.value as keyof typeof states}:t)})}>
                            {Object.entries(states).map(([v,n])=><option key={v} value={v}>{n}</option>)}
                        </select></label>
                        {([["duration","Duração"],["price","Preço por pessoa e moeda"],["bookingUrl","Link do operador (HTTPS)"],["route", "Transporte e percurso"], ["departure", "Partida (data e hora locais)"],
                            ["arrival", "Chegada (data e hora locais)"], ["tips", "Dicas para este transporte"]] as const).map(([key, label]) =>
                            <Field key={key} label={label} multiline={key === "tips"} value={segment[key]??""} onChange={value => updateDay({
                                transports: day.transports?.map((item, j) => i === j ? { ...item, [key]: value } : item),
                            })} />)}
                        <button className={buttonClass + " justify-self-start"} onClick={() => updateDay({
                            transports: day.transports?.filter((_, j) => i !== j),
                        })}>Retirar transporte</button>
                    </div>)}
                    <button className={buttonClass} disabled={(day.transports?.length ?? 0) >= 12} onClick={() => updateDay({
                        transports: [...day.transports ?? [], { route: "", departure: "", arrival: "", tips: "" }],
                    })}>Adicionar transporte</button>
                </div>
                <Field label="Logística do dia" multiline value={day.logistics} onChange={logistics => updateDay({ logistics })} />
                <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={draft.transitDates.includes(day.date)}
                        onChange={event => update({ ...draft, transitDates: event.target.checked
                            ? [...draft.transitDates, day.date] : draft.transitDates.filter(date => date !== day.date) })} />
                    Mostrar a logística deste dia na secção de transportes
                </label>
                {([["lunch", "Almoço"], ["dinner", "Jantar"]] as const).map(([key, label]) =>
                    <details open data-jump={key==="lunch"?"meals":"dinner"} className="rounded border border-gray-500/40 p-3" key={key}>
                        <summary className="cursor-pointer">{label}{day[key]?.nome ? " · " + day[key].nome : ""}</summary>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            {([["nome", "Restaurante"], ["porque", "Sugestão"], ["morada", "Morada"], ["preco", "Preço"], ["maps", "Link do Google Maps"]] as const)
                                .map(([field, title]) => <Field key={field} label={title} value={day[key]?.[field] ?? ""}
                                    onChange={value => updateDay({ [key]: { ...(day[key] ?? emptyMeal), ...(field==="nome"||field==="morada"?{maps:""}:{}), [field]: value } })} />)}
                            <button className={buttonClass + " self-end"} onClick={() => updateDay({ [key]: null })}>Retirar sugestão de {label.toLowerCase()}</button>
                        </div>
                    </details>)}
                <Field anchor="photo" label="Pesquisa da fotografia do dia (local público em inglês)" value={draft.photoQueries[index + 1]} onChange={value => updatePhoto(index + 1, value)} />
            </>}
            {(day || section === "cover") && <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                    <button className={buttonClass} type="button" disabled={!draft.photoQueries[slot]?.trim()} onClick={()=>gallery?setGallery(null):void findPhotos()}>
                        {busy==="photos"?"A procurar fotografias…":gallery?"Fechar fotografias":"Escolher fotografia"}
                    </button>
                    {draft.photoPins?.[slot]?<>
                        <a className="text-sm underline" target="_blank" rel="noreferrer" href={draft.photoPins[slot]}>Ver fotografia escolhida</a>
                        <button className={buttonClass} type="button" onClick={()=>updatePhoto(slot,draft.photoQueries[slot])}>Voltar à escolha automática</button>
                    </>:<span className="text-sm opacity-80">{day&&!draft.photoQueries[slot]?"Sem fotografia":"Escolha automática"}</span>}
                </div>
                {gallery?.length===0&&<p>Não encontrei fotografias para esta pesquisa. Experimenta o nome do monumento e da cidade.</p>}
                {gallery&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {gallery.map(item=><div key={item.source} className="space-y-1">
                        <button type="button" className="w-full overflow-hidden rounded-lg border border-slate-400/40 hover:border-orange-500" onClick={()=>updatePhoto(slot,draft.photoQueries[slot],item.source)}>
                            <span role="img" aria-label={item.location} className="block aspect-[420/265] bg-cover bg-center" style={{backgroundImage:"url("+item.thumbnail+")"}}/>
                            <span className="block p-2 text-sm">{draft.photoPins?.[slot]===item.source?"Selecionada":"Usar esta fotografia"}</span>
                        </button>
                        <a className="block text-xs underline" href={item.source} target="_blank" rel="noreferrer">{item.author} · {item.license}</a>
                    </div>)}
                </div>}
                <p className="text-sm opacity-75">Pesquisa só locais públicos. Deixa a pesquisa do dia vazia para omitir a imagem. Guarda o rascunho para manter a tua escolha.</p>
            </div>}
                </fieldset>
            </div>
        </div>}
        {preview && <section data-jump="preview" className="space-y-2 rounded-xl border border-slate-400/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <a className="text-sm underline" href={preview.url} target="_blank" rel="noreferrer">Abrir PDF noutro separador</a>
                <button type="button" className={buttonClass} onClick={()=>{setPreview(null);jump("editor");}}>Fechar pré-visualização</button>
            </div>
            <iframe className="h-[68vh] w-full rounded border border-slate-400/30" src={preview.url} title="Pré-visualização do guia de viagem"/>
        </section>}
    </div>;
}
