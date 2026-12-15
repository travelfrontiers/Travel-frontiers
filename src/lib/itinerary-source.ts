import { supabaseAdminConfig } from "./crm-api";
import { readBounded } from "./studio-request";

export const uploadLimit = 4 * 1024 * 1024;
const migrationLimit = 20 * 1024 * 1024;
const bucket = "private-itinerary-sources";
const keyPattern = /^(?:[0-9a-f-]{36}|[0-9a-f]{64})\.(pdf|docx|txt|doc)$/;
const contentTypes: Record<string, string> = {
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    txt: "text/plain",
    doc: "application/msword",
};

export function sourceExtension(key: unknown) {
    return typeof key === "string" ? keyPattern.exec(key)?.[1] : undefined;
}

function storage() {
    const config = supabaseAdminConfig();
    if (!config) throw new Error("Armazenamento indisponível.");
    return { url: config.url + "/storage/v1", headers: config.headers };
}

async function ensureBucket() {
    const { url, headers } = storage();
    const info = await fetch(`${url}/bucket/${bucket}`, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (info.ok) {
        const existing = await info.json();
        if (existing.public !== false) throw new Error("O armazenamento não é privado.");
        return;
    }
    if (info.status !== 404 && info.status !== 400) throw new Error("Armazenamento indisponível.");
    const created = await fetch(`${url}/bucket`, {
        method: "POST", headers, cache: "no-store", signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ id: bucket, name: bucket, public: false, file_size_limit: migrationLimit }),
    });
    if (created.ok) return;
    const retry = await fetch(`${url}/bucket/${bucket}`, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!retry.ok || (await retry.json()).public !== false) throw new Error("Não foi possível criar armazenamento privado.");
}

export async function savePrivateSource(key: string, bytes: Buffer) {
    const extension = sourceExtension(key);
    if (!extension || !bytes.length || bytes.length > migrationLimit) throw new Error("Ficheiro inválido.");
    await ensureBucket();
    const { url, headers } = storage();
    const response = await fetch(`${url}/object/${bucket}/${key}`, {
        method: "POST", cache: "no-store", signal: AbortSignal.timeout(20_000),
        headers: { ...headers, "Content-Type": contentTypes[extension], "x-upsert": "true", "Cache-Control": "private, no-store" },
        body: new Uint8Array(bytes),
    });
    if (!response.ok) throw new Error("Não foi possível guardar o ficheiro privado.");
}

export async function loadPrivateSource(key: string) {
    if (!sourceExtension(key)) throw new Error("Ficheiro inválido.");
    const { url, headers } = storage();
    const response = await fetch(`${url}/object/authenticated/${bucket}/${key}`, {
        headers, cache: "no-store", signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error("Ficheiro privado indisponível.");
    return readBounded(response.body, migrationLimit);
}

export function isRecognizedSource(bytes: Buffer, extension: string) {
    if (!bytes.length) return false;
    if (extension === "pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
    if (extension === "docx") return bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    if (extension !== "txt" || bytes.includes(0)) return false;
    try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); return true; }
    catch { return false; }
}

export async function privateItineraryDraft(id: string, draft?: string) {
    return privateItineraryJson(id, "drafts", draft);
}

export async function privateReview(id:string,signature?:string){
    return privateItineraryJson(id,"reviews",signature===undefined?undefined:JSON.stringify({signature}));
}

export async function privateItineraryFacts(id: string, facts?: string) {
    return privateItineraryJson(id, "facts", facts);
}

export async function privateItineraryRun(id: string, run?: string) {
    return privateItineraryJson(id, "runs", run);
}

export const translationCodes=["en","fr","es","de","it","nl","sv","da","no","fi","id","ja","ko","zh"] as const;
export async function privateTranslation(id:string,lang:string,data?:string){
    const code=translationCodes.find(c=>c===lang);
    if(!code)throw new TypeError("Idioma indisponível.");
    return privateItineraryJson(id,"translations/"+code,data);
}

async function privateItineraryJson(id: string, namespace: string, draft?: string) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new TypeError("Roteiro inválido.");
    if (draft !== undefined && namespace === "facts") await ensureBucket();
    const { url, headers } = storage();
    const path = `${bucket}/${namespace}/${id}.json`;
    const response = await fetch(`${url}/object/${draft === undefined ? "authenticated/" : ""}${path}`, {
        headers: draft === undefined ? headers : { ...headers, "Content-Type": "application/json", "x-upsert": "true", "Cache-Control": "private, no-store" },
        method: draft === undefined ? "GET" : "POST",
        body: draft, cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    if (draft === undefined && response.status === 404) return null;
    if (draft === undefined && response.status === 400) {
        const error = await response.json().catch(() => null);
        if (String(error?.statusCode) === "404" || error?.error === "not_found") return null;
    }
    if (!response.ok) throw new Error("O armazenamento privado do roteiro está indisponível.");
    return draft === undefined ? JSON.parse((await readBounded(response.body, namespace.startsWith("translations/")?2_000_000:350_000)).toString("utf8")) : null;
}

/** Delete only a single itinerary's generated draft and reviewed facts. */
export async function deletePrivateItinerary(id: string) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new TypeError("Roteiro inválido.");
    const { url, headers } = storage();
    const response = await fetch(`${url}/object/${bucket}`, {
        method: "DELETE", headers, cache: "no-store", signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({ prefixes: [`reviews/${id}.json`, `drafts/${id}.json`, `facts/${id}.json`, `runs/${id}.json`, ...translationCodes.map(code=>"translations/"+code+"/"+id+".json")] }),
    });
    if (response.ok) return;
    if (response.status === 404 || response.status === 400) {
        const result = await response.json().catch(() => null);
        // A brand new document may have no storage bucket or generated files yet.
        if (result?.code === "NoSuchBucket" || result?.code === "NoSuchKey" ||
            String(result?.message).toLowerCase() === "bucket not found") return;
    }
    throw new Error("Não foi possível apagar os dados privados do roteiro.");
}
