import { describe, expect, it } from "vitest";
import { buildBody, readText, toGeminiSchema } from "./gemini";

describe("gemini request/response", () => {
  it("builds a generateContent body with system, roles and JSON schema", () => {
    const b = buildBody({
      system: "sistem",
      messages: [{ role: "user", content: "merhaba" }, { role: "assistant", content: "selam" }],
      schema: { type: "object", properties: { tarih: { anyOf: [{ type: "string" }, { type: "null" }] } } },
      maxTokens: 1000,
    });
    expect(b.systemInstruction.parts[0].text).toBe("sistem");
    expect(b.contents.map((c) => c.role)).toEqual(["user", "model"]); // Gemini calls the assistant "model"
    expect(b.generationConfig).toMatchObject({ maxOutputTokens: 1000, responseMimeType: "application/json" });
    // anyOf [string, null] → type array, which Gemini's JSON Schema subset supports
    expect((b.generationConfig as any).responseJsonSchema.properties.tarih).toEqual({ type: ["string", "null"] });
  });
  it("plain chat has no JSON mode", () => {
    expect(buildBody({ system: "s", messages: [{ role: "user", content: "x" }], maxTokens: 10 }).generationConfig).toEqual({ maxOutputTokens: 10 });
  });
  it("keeps enums and nested arrays when converting schemas", () => {
    expect(toGeminiSchema({ type: "array", items: { type: "string", enum: ["a", "b"] } })).toEqual({ type: "array", items: { type: "string", enum: ["a", "b"] } });
  });
  it("reads text, skips thought parts, and reports blocks", () => {
    expect(readText({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "düşünce", thought: true }, { text: "cevap" }] } }] })).toBe("cevap");
    expect(() => readText({ promptFeedback: { blockReason: "SAFETY" } })).toThrow(/engellendi/);
    expect(() => readText({ candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] })).toThrow(/engellendi/);
    expect(() => readText({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: '{"a":' }] } }] }, true)).toThrow(/yarıda/);
    expect(() => readText({ candidates: [] })).toThrow();
  });
});
