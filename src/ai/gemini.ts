// Google Gemini REST (v1beta generateContent): request building and response reading, no I/O.
// Docs: https://ai.google.dev/api/generate-content , structured output via responseMimeType + responseJsonSchema.

export interface GenMessage { role: "user" | "assistant"; content: string }
export interface GenRequest { system: string; messages: GenMessage[]; schema?: Record<string, unknown>; maxTokens: number }

export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
// Stable text models first (Gemini models page, Dec 2026); the desktop app picks the first one the key can use.
export const PREFERRED_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];

// Gemini's JSON Schema subset has no anyOf; "string or null" is written as a type array.
export function toGeminiSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(toGeminiSchema);
  if (!s || typeof s !== "object") return s;
  const o = s as Record<string, unknown>;
  const any = o.anyOf as { type?: string }[] | undefined;
  if (any && any.length === 2 && any.some((x) => x.type === "null")) {
    const other = any.find((x) => x.type !== "null")!;
    return { ...toGeminiSchema(other) as object, type: [other.type, "null"] };
  }
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toGeminiSchema(v)]));
}

export function buildBody(r: GenRequest) {
  return {
    systemInstruction: { parts: [{ text: r.system }] },
    contents: r.messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    generationConfig: {
      maxOutputTokens: r.maxTokens,
      ...(r.schema ? { responseMimeType: "application/json", responseJsonSchema: toGeminiSchema(r.schema) } : {}),
    },
  };
}

interface GeminiResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
}

const BLOCKED = ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"];

export function readText(res: GeminiResponse, expectJson = false): string {
  if (res.promptFeedback?.blockReason) throw new Error(`İstek Gemini tarafından engellendi (${res.promptFeedback.blockReason})`);
  const c = res.candidates?.[0];
  if (!c) throw new Error("Gemini cevap vermedi");
  if (c.finishReason && BLOCKED.includes(c.finishReason)) throw new Error(`Cevap Gemini tarafından engellendi (${c.finishReason})`);
  const text = (c.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
  if (expectJson && c.finishReason === "MAX_TOKENS") throw new Error("Cevap yarıda kesildi, tekrar deneyin");
  if (!text) throw new Error("Gemini boş cevap verdi");
  return text;
}
