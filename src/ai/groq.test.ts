import { describe, expect, it } from "vitest";
import { buildBody, describeError, forModel, readText } from "./groq";

const req = { system: "sistem", messages: [{ role: "user" as const, content: "merhaba" }, { role: "assistant" as const, content: "selam" }], maxTokens: 900 };
const schema = { type: "object", additionalProperties: false, required: ["a"], properties: { a: { type: "string" } } };

describe("groq request/response", () => {
  it("builds an OpenAI-style chat body with the system prompt first", () => {
    const b = buildBody(req);
    expect(b.messages.map((m) => m.role)).toEqual(["system", "user", "assistant"]);
    expect(b.max_completion_tokens).toBe(900);
    expect(b).not.toHaveProperty("response_format");
  });
  it("uses strict json_schema for supporting models and falls back to json_object otherwise", () => {
    const b = buildBody({ ...req, schema });
    const strict = forModel(b, "openai/gpt-oss-120b");
    expect(strict.response_format).toMatchObject({ type: "json_schema", json_schema: { strict: true, schema } });
    expect(strict).toMatchObject({ model: "openai/gpt-oss-120b", include_reasoning: false });
    const loose = forModel(b, "some/other-model");
    expect(loose.response_format).toEqual({ type: "json_object" });
    expect((loose.messages as { content: string }[])[0].content).toContain('"required":["a"]');
  });
  it("hides reasoning for Qwen", () => {
    expect(forModel(buildBody(req), "qwen/qwen3.8-27b").reasoning_format).toBe("hidden");
  });
  it("reads the answer and rejects empty or cut-off JSON", () => {
    expect(readText({ choices: [{ finish_reason: "stop", message: { content: "<think>x</think> cevap" } }] })).toBe("cevap");
    expect(() => readText({ choices: [{ finish_reason: "length", message: { content: '{"a":' } }] }, true)).toThrow(/yarıda/);
    expect(() => readText({ choices: [{ message: { content: "" } }] })).toThrow(/boş/);
    expect(() => readText({})).toThrow();
  });
  it("words quota and other errors for the user", () => {
    expect(describeError(429, "Rate limit reached ... on tokens per minute (TPM): Limit 8000", 7)).toMatchObject({ daily: false, retry: false });
    expect(describeError(429, "Rate limit reached ... on tokens per minute (TPM)", 7).text).toMatch(/7 saniye/);
    expect(describeError(429, "Rate limit reached ... on requests per day (RPD): Limit 1000", 842)).toMatchObject({ daily: true });
    expect(describeError(429, "... on requests per day (RPD)", 842).text).toMatch(/15 dakika/);
    expect(describeError(429, "... on tokens per day (TPD)", 7200).text).toMatch(/2 saat/);
    expect(describeError(401).text).toMatch(/anahtar/i);
    expect(describeError(503).retry).toBe(true);
    expect(describeError(404, "The model `x` has been decommissioned").text).toMatch(/model/);
  });
});
