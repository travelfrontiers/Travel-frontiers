import { GoogleGenAI, type ThinkingLevel } from "@google/genai";

export async function generateText(prompt: string, options: { json?: boolean; maxTokens: number; timeoutMs?: number; schema?: Record<string, unknown>; model?: string; thinkingLevel?: ThinkingLevel }) {
    const apiKey = process.env.GEMINI_API_KEY;
    const model = options.model?.trim() || process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
    if (!apiKey) throw new Error("Gemini indisponível.");
    const client = new GoogleGenAI({ apiKey, httpOptions: { timeout: options.timeoutMs ?? 20_000 } });
    const response = await client.models.generateContent({
        model,
        contents: prompt,
        config: {
            maxOutputTokens: options.maxTokens,
            ...(options.thinkingLevel ? {thinkingConfig:{thinkingLevel:options.thinkingLevel}} : {}),
            ...(options.json || options.schema ? { responseMimeType: "application/json" } : {}),
            ...(options.schema ? { responseJsonSchema: options.schema } : {}),
        },
    });
    if (options.schema && response.candidates?.[0]?.finishReason === "MAX_TOKENS") {
        throw new RangeError("A resposta atingiu o limite de texto.");
    }
    if (!response.text?.trim()) throw new Error("Resposta Gemini vazia.");
    return response.text.trim();
}
