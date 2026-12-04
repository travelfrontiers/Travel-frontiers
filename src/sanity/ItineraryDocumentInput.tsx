import { Box } from "@sanity/ui";
import type { ObjectInputProps } from "sanity";
import { itineraryWorkspaceUrl } from "@/lib/itinerary-workspace";

export function ItineraryDocumentInput(props: ObjectInputProps) {
    const id = String(props.value?._id ?? "").replace(/^drafts\./, "");
    return <div className="space-y-4">
        {id && <Box paddingBottom={2}>
            <a className="inline-flex rounded-lg border border-current/30 px-4 py-2 font-semibold underline-offset-4 hover:underline"
                href={itineraryWorkspaceUrl({type:"document",id})} target="_blank" rel="noopener noreferrer">Abrir editor de roteiro ↗</a>
            <p className="mt-2 text-sm">Abre numa página dedicada, sem gerar um novo roteiro.</p>
        </Box>}
        {props.renderDefault(props)}
    </div>;
}
