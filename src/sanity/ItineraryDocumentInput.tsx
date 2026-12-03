import { Button, Dialog, Flex } from "@sanity/ui";
import { useRef, useState } from "react";
import { type ObjectInputProps } from "sanity";
import { ItineraryPdfReview } from "./actions/ItineraryPdfReview";

export function ItineraryDocumentInput(props: ObjectInputProps) {
    const [review, setReview] = useState(false);
    const dirty = useRef(false);
    const id = String(props.value?._id ?? "").replace(/^drafts\./, "");
    const title = String(props.value?.title ?? "");
    const notes = String(props.value?.notes ?? "");
    const source = typeof props.value?.privateSource === "string" ? props.value.privateSource : undefined;

    return <div className="space-y-4">
        <Flex gap={2} wrap="wrap">
            <Button type="button" text={source ? "Gerar ou rever roteiro" : "Rever roteiro"} tone="primary" disabled={!id} onClick={() => setReview(true)} />
        </Flex>
        {props.renderDefault(props)}
        {review && <Dialog id="itinerary-review" header="Rever guia de viagem" width={4}
            onClose={() => {
                if (dirty.current && !window.confirm("Fechar e perder as alterações ainda não guardadas?")) return;
                dirty.current = false;
                setReview(false);
            }}>
            <ItineraryPdfReview key={id} id={id} title={title} source={source} notes={notes}
                onDirty={value => { dirty.current = value; }} />
        </Dialog>}
    </div>;
}
