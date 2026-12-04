import { finalizeNasFile, uploadNasFile, type CrmStoredFile, type NasPending } from "./crm-nas-client";
import { lisbonDay } from "./crm-calendar";
import type { AuthorizedFetch } from "./crm-office-types";

const pdfType = "application/pdf";
const maxPdfBytes = 20 * 1024 * 1024;
export type ItineraryPdfPending = { tripId: string; preview: Blob; nas: NasPending };

export class ItineraryPdfAssociationError extends Error {
    constructor(public readonly pending: ItineraryPdfPending) {
        super("A cópia já está no NAS, mas ainda não aparece na ficha. Tenta concluir a ligação sem enviar outra cópia.");
        this.name = "ItineraryPdfAssociationError";
    }
}

/** Archives the exact displayed PDF, via the existing trip-scoped, signed NAS upload. */
export async function archiveItineraryPdf(
    authorizedFetch: AuthorizedFetch, tripId: string, preview: Blob, title: string, pending?: ItineraryPdfPending | null,
): Promise<CrmStoredFile> {
    if (pending && (pending.tripId !== tripId || pending.preview !== preview)) {
        throw new Error("A cópia pendente pertence a outro PDF. Guarda este PDF separadamente.");
    }
    if (!pending) {
        if (preview.size < 5 || preview.size > maxPdfBytes || await preview.slice(0, 5).text() !== "%PDF-") {
            throw new Error("A pré-visualização não é um PDF válido ou excede os 20 MB aceites pelo NAS.");
        }
        const label = Array.from(title.normalize("NFC").replace(/[^\p{L}\p{N} _.-]/gu, "").trim()).slice(0, 56).join("") || "Viagem";
        const day = lisbonDay(new Date().toISOString());
        const file = new File([preview], `Roteiro - ${label} - ${day}.pdf`, { type: pdfType });
        pending = { tripId, preview, nas: await uploadNasFile(authorizedFetch, file, { tripId }) };
    }
    try {
        const file = await finalizeNasFile(authorizedFetch, pending.nas);
        if (!file?.id) throw new Error("A resposta do CRM não confirmou a associação.");
        return file;
    } catch {
        throw new ItineraryPdfAssociationError(pending);
    }
}
