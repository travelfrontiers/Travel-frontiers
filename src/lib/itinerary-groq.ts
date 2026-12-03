import { setTimeout as wait } from "node:timers/promises";

export const groqItineraryModel = "qwen/qwen3.8-27b";
export function isGroqItineraryPreview() {
    return process.env.VERCEL_ENV === "preview" &&
        process.env.VERCEL_GIT_COMMIT_REF === "dot-itinerary-groq-admin";
}

function closeSchema(schema: Record<string, unknown>): Record<string, unknown> {
    if (schema.type === "object" && schema.properties) {
        const properties = Object.fromEntries(Object.entries(schema.properties as Record<string, Record<string, unknown>>)
            .map(([key, value]) => [key, closeSchema(value)]));
        return { ...schema, properties, required: Object.keys(properties), additionalProperties: false };
    }
    if (schema.type === "array" && schema.items) {
        return { ...schema, items: closeSchema(schema.items as Record<string, unknown>) };
    }
    return schema;
}

export async function generateGroqItinerary(
    prompt: string, schema: Record<string, unknown>, stage: "facts" | "plan", signal?: AbortSignal,
) {
    if (!isGroqItineraryPreview()) throw new Error("Groq indisponível neste ambiente.");
    const key = process.env.GROQ_API_KEY;
    if (!key) throw new Error("Groq não configurado no Preview.");
    const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST", cache: "no-store", headers,
        signal: AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]),
        body: JSON.stringify({
            model: groqItineraryModel, messages: [{ role: "user", content: prompt }],
            reasoning_effort: "none", reasoning_format: "hidden", temperature: 0.3,
            max_completion_tokens: stage === "facts" ? 1400 : 4600,
            response_format: { type: "json_schema", json_schema: {
                name: stage === "facts" ? "travel_facts" : "itinerary", strict: true, schema: closeSchema(schema),
            } },
        }),
    });
    if (!response.ok) {
        const retryAfter = Number(response.headers.get("retry-after"));
        throw Object.assign(new Error("Groq não conseguiu processar o pedido."), {
            status: response.status, retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : undefined,
        });
    }
    const result = await response.json();
    const choice = result.choices?.[0];
    if (choice?.finish_reason === "length" || !choice?.message?.content) {
        throw new RangeError("O Groq não devolveu o bloco completo.");
    }
    await wait(0, undefined, { signal });
    return choice.message.content as string;
}
