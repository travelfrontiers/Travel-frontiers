import { NextResponse } from "next/server";
import { studioBearer } from "@/lib/crm-api";
import { authorizeTool, studioJson } from "@/lib/studio-request";
import { deletePrivateItinerary } from "@/lib/itinerary-source";
import { itineraryTarget } from "@/lib/itinerary-workspace";
import { writeClient } from "@/sanity/client";

export const maxDuration = 40;
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
    const denied = await authorizeTool(request, "itinerary-review");
    if (denied) return denied;
    const token = studioBearer(request);
    const body = await studioJson(request, 1024).catch(() => null);
    if (!token || body?.confirmed !== true) {
        return NextResponse.json({ error: "Confirma que queres apagar o roteiro." }, { status: 400, headers });
    }
    const field = body.type === "trip" ? "viagem" : body.type === "document" ? "documento" : null;
    const target = field && typeof body.id === "string" ? itineraryTarget(new URLSearchParams({ [field]: body.id }).toString()) : null;
    // Keep document IDs separate from the key namespace used by CRM-linked itineraries.
    if (!target || (target.type === "document" && target.id.startsWith("crm-"))) {
        return NextResponse.json({ error: "Roteiro inválido." }, { status: 400, headers });
    }
    let documentsRemoved = false;
    try {
        if (target.type === "document") {
            const client = writeClient.withConfig({ token, perspective: "raw" });
            const ids = [target.id, "drafts." + target.id];
            const rows = await client.fetch<{ _id: string; _type: string; _rev: string }[]>(
                '*[_id in $ids]{_id,_type,_rev}', { ids },
            );
            if (rows.some(row => row._type !== "roteiro" || !ids.includes(row._id))) {
                return NextResponse.json({ error: "O documento não é um roteiro." }, { status: 409, headers });
            }
            if (rows.length) {
                const tx = client.transaction();
                for (const row of rows) {
                    // Abort the whole transaction if this version changed after being read.
                    tx.patch(row._id, patch => patch.ifRevisionId(row._rev).unset(["notes"]));
                    tx.delete(row._id);
                }
                await tx.commit({ visibility: "sync" });
                documentsRemoved = true;
            }
        }
        // Never delete source attachments, NAS copies, shared assets or CRM records.
        await deletePrivateItinerary(target.type === "trip" ? "crm-" + target.id : target.id);
        return NextResponse.json({ deleted: true }, { headers });
    } catch {
        const error = documentsRemoved
            ? "O roteiro saiu da lista, mas não foi possível limpar o rascunho guardado. Tenta novamente sem sair do editor."
            : "Não foi possível concluir a eliminação do roteiro. Tenta novamente.";
        return NextResponse.json({ error }, { status: 502, headers });
    }
}
