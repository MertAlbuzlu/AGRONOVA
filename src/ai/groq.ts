// Groq (OpenAI-compatible Chat Completions): request building, response reading and error wording. No I/O.
// Docs: https://console.groq.com/docs/overview , structured output: https://console.groq.com/docs/structured-outputs

export interface GenMessage { role: "user" | "assistant"; content: string }
export interface GenRequest { system: string; messages: GenMessage[]; schema?: Record<string, unknown>; maxTokens: number }

export const GROQ_BASE = "https://api.groq.com/openai/v1";
// Fallback order only: the model actually used comes from GROQ_MODEL, the Settings choice, or the first of these the key can use.
// Production models on the Groq models page (Dec 2026); keep in sync with electron/groq.cjs.
export const PREFERRED_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"];

/** Body the page sends; the desktop main process adds the model and reasoning options. */
export function buildBody(r: GenRequest) {
  return {
    messages: [{ role: "system", content: r.system }, ...r.messages.map((m) => ({ role: m.role, content: m.content }))],
    max_completion_tokens: r.maxTokens,
    temperature: r.schema ? 0.2 : 0.4,
    ...(r.schema ? { response_format: { type: "json_schema", json_schema: { name: "agri_brain", strict: true, schema: r.schema } } } : {}),
  };
}

/** Models that accept strict json_schema; others get json_object (the schema then only guides via the prompt). */
export const STRICT_JSON_MODELS = /^(openai\/gpt-oss-(20b|120b)|qwen\/qwen3\.8-27b|meta-models\/muse-spark-open)$/;

/** Adds what depends on the model: reasoning kept out of the answer, and JSON mode the model supports. */
export function forModel(body: Record<string, unknown>, model: string) {
  const out: Record<string, unknown> = { ...body, model };
  if (/^openai\/gpt-oss/.test(model)) Object.assign(out, { include_reasoning: false, reasoning_effort: "low" });
  else if (/qwen3|minimax|muse/.test(model)) out.reasoning_format = "hidden";
  const rf = body.response_format as { type?: string; json_schema?: { schema?: unknown } } | undefined;
  if (rf?.type === "json_schema" && !STRICT_JSON_MODELS.test(model)) {
    out.response_format = { type: "json_object" };
    const msgs = (body.messages as { role: string; content: string }[]).slice();
    msgs[0] = { ...msgs[0], content: `${msgs[0].content}\n\nYalnızca şu JSON şemasına uyan tek bir JSON nesnesi döndür:\n${JSON.stringify(rf.json_schema?.schema)}` };
    out.messages = msgs;
  }
  return out;
}

interface GroqResponse { choices?: { finish_reason?: string; message?: { content?: string | null } }[] }

export function readText(res: GroqResponse, expectJson = false): string {
  const c = res.choices?.[0];
  if (!c) throw new Error("Groq cevap vermedi");
  const text = (c.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (expectJson && c.finish_reason === "length") throw new Error("Cevap yarıda kesildi, tekrar deneyin");
  if (!text) throw new Error("Groq boş cevap verdi, tekrar deneyin");
  return text;
}

/** Turkish, user-facing wording for a failed Groq call. `daily` tells the caller not to retry today. */
export function describeError(status: number, message = "", retryAfterSec?: number): { text: string; daily: boolean; retry: boolean } {
  if (status === 401) return { text: "Groq API anahtarı geçersiz. ⚙️ Ayarlar'dan anahtarı kontrol edin.", daily: false, retry: false };
  if (status === 403) return { text: "Bu anahtarın Groq API erişimi yok.", daily: false, retry: false };
  if (status === 404 || /decommissioned|does not exist|model_not_found/i.test(message))
    return { text: "Seçili Groq modeli artık kullanılamıyor. ⚙️ Ayarlar'dan başka bir model seçin.", daily: false, retry: false };
  if (status === 413) return { text: "Soru ve ekran verileri çok uzun. Daha kısa bir soru deneyin veya yeni sohbet başlatın.", daily: false, retry: false };
  if (status === 429) {
    const daily = /per day|\(RPD\)|\(TPD\)/i.test(message) || (retryAfterSec ?? 0) > 600;
    if (daily) {
      const m = retryAfterSec ? Math.ceil(retryAfterSec / 60) : null;
      const when = !m ? "daha sonra" : m < 90 ? `yaklaşık ${m} dakika sonra` : `yaklaşık ${Math.round(m / 60)} saat sonra`;
      return { text: `Groq'un günlük ücretsiz kullanım limiti doldu; yapay zekâ ${when} tekrar kullanılabilir. Haritalar, hava ve ürün analizleri çalışmaya devam ediyor.`, daily: true, retry: false };
    }
    const s = Math.max(1, Math.ceil(retryAfterSec ?? 20));
    return { text: `Groq dakikalık istek limitine ulaşıldı. Lütfen ${s} saniye sonra tekrar deneyin.`, daily: false, retry: false };
  }
  if (status === 498 || status === 500 || status === 502 || status === 503)
    return { text: "Groq şu an yoğun veya bakımda. Birkaç saniye sonra tekrar deneyin.", daily: false, retry: true };
  if (status === 400) return { text: `Groq isteği kabul etmedi: ${message || "geçersiz istek"}`, daily: false, retry: false };
  return { text: message || `Groq hatası (HTTP ${status})`, daily: false, retry: false };
}
