import type { SanityClient, SanityDocument } from "sanity";
import { studioFetch } from "@/sanity/studio-fetch";

export const itineraryUploadMax = 4 * 1024 * 1024;
type UploadResult = { key: string };
type ItineraryDocument = SanityDocument & {privateSource?:string};
const docId = /^[a-zA-Z0-9_-]{1,128}$/;
const attachmentKey = /^[0-9a-f-]{36}\.(pdf|docx|txt)$/;

export function itinerarySourceFormat(file: Pick<File,"name"|"size">) {
    const extension = file.name.split(".").at(-1)?.toLowerCase();
    if (!extension || !["pdf","docx","txt"].includes(extension)) throw new TypeError("Escolhe um ficheiro PDF, DOCX ou TXT.");
    if (!file.size || file.size > itineraryUploadMax) throw new TypeError("O ficheiro está vazio ou excede o limite de 4 MB.");
    return extension;
}

export async function uploadItinerarySource(client: SanityClient, file: File): Promise<UploadResult> {
    const extension = itinerarySourceFormat(file);
    const response = await studioFetch(client,"/api/itinerary-source?"+new URLSearchParams({extension}),{method:"POST",body:file});
    const result = await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(typeof result.error==="string"?result.error:"Não foi possível guardar o ficheiro privado.");
    if (typeof result.key!=="string" || !attachmentKey.test(result.key)) throw new Error("O armazenamento não confirmou o ficheiro.");
    return {key:result.key};
}

export async function attachItinerarySource(client: SanityClient, id: string, key: string, expectedSource?: string) {
    if (!docId.test(id) || !attachmentKey.test(key)) throw new TypeError("Referência de roteiro ou de ficheiro inválida.");
    const draftId = "drafts."+id;
    const raw = client.withConfig({useCdn:false,perspective:"raw"});
    const [draft,published] = await raw.getDocuments<ItineraryDocument>([draftId,id]);
    const current = draft ?? published;
    if (!current || current._type!=="roteiro") throw new Error("Não foi possível encontrar este roteiro.");
    if (draft && draft.privateSource===key) return;
    if ((current.privateSource||undefined)!==(expectedSource||undefined)) throw new Error("O ficheiro foi entretanto alterado noutro separador. Reabre o roteiro antes de o substituir.");
    if (draft) {
        await raw.patch(draftId).ifRevisionId(draft._rev).set({privateSource:key}).commit({visibility:"sync"});
        return;
    }
    // Preserve the published version. If a draft appeared concurrently, do not overwrite it.
    const fields = Object.fromEntries(Object.entries(current).filter(([field])=>!field.startsWith("_")));
    const created = await raw.createIfNotExists({...fields,_id:draftId,_type:"roteiro",privateSource:key},{visibility:"sync"});
    if (created.privateSource!==key) throw new Error("Foi criado outro rascunho entretanto. Reabre o roteiro antes de alterar o ficheiro.");
}
