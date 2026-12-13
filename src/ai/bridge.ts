// Where AI calls go: the desktop app's main process when present (API key, model choice, cache and quota guard stay there),
// otherwise straight to the Groq API with the key from Settings (development in the browser).
import { buildBody, describeError, forModel, GROQ_BASE, PREFERRED_MODELS, readText, type GenRequest } from "./groq";

export interface AiStatus { connected: boolean; source: string | null; error: string | null; model?: string | null; models?: string[] }

/** What the main process returns for a generate call: the Groq JSON, or the failure as data. */
type GenResult = { ok: true; json: unknown; cached?: boolean } | { ok: false; status: number; message: string; retryAfter?: number };

declare global {
  interface Window {
    agriAI?: {
      test(): Promise<AiStatus>;
      setKey(key: string): Promise<AiStatus>;
      clearKey(): Promise<AiStatus>;
      setModel(model: string): Promise<AiStatus>;
      generate(body: unknown): Promise<GenResult>;
    };
  }
}

export const desktopAI = () => (typeof window !== "undefined" ? window.agriAI ?? null : null);

// Stand-in "key" meaning "use the desktop connection"; never sent anywhere.
export const DESKTOP_KEY = "desktop-bridge";

export function failureText(r: { status: number; message: string; retryAfter?: number }): string {
  if (r.message === "no-key") return "Yapay zekâ bağlı değil: ⚙️ Ayarlar'dan Groq API anahtarı girin.";
  if (r.status === 0) return r.message === "timeout" ? "Groq zamanında cevap vermedi. Biraz sonra tekrar deneyin." : "Groq'a ulaşılamadı. İnternet bağlantınızı kontrol edin; uygulamanın diğer bölümleri çalışmaya devam ediyor.";
  return describeError(r.status, r.message, r.retryAfter).text;
}

let model: string | null = null; // the model the main process uses; needed for model-specific options

/** What the last successful Groq call cost and how long it took (shown under answers, so the AI's work is visible). */
export interface CallInfo { model: string | null; ms: number; promptTokens: number | null; completionTokens: number | null; cached: boolean }
let lastCall: CallInfo | null = null;
export const lastCallInfo = () => lastCall;

export async function generate(apiKey: string, req: GenRequest): Promise<string> {
  const d = desktopAI();
  const started = performance.now();
  const result: GenResult = d ? await (async () => {
    model ??= (await d.test()).model ?? PREFERRED_MODELS[0];
    return d.generate(forModel(buildBody(req), model));
  })() : await browserCall(apiKey, req);
  if (!result.ok) throw new Error(failureText(result));
  const j = result.json as { model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } } | null;
  lastCall = { model: j?.model ?? model, ms: Math.round(performance.now() - started), promptTokens: j?.usage?.prompt_tokens ?? null, completionTokens: j?.usage?.completion_tokens ?? null, cached: !!result.cached };
  return readText(result.json as Parameters<typeof readText>[0], !!req.schema);
}

/** Lets the page know the model changed in Settings. */
export const setActiveModel = (m: string | null | undefined) => { model = m ?? null; };

async function browserCall(apiKey: string, req: GenRequest): Promise<GenResult> {
  if (!apiKey) return { ok: false, status: 401, message: "no-key" };
  try {
    const res = await fetch(`${GROQ_BASE}/chat/completions`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(forModel(buildBody(req), PREFERRED_MODELS[0])), signal: AbortSignal.timeout(25000),
    });
    const json = await res.json().catch(() => null);
    if (res.ok) return { ok: true, json };
    return { ok: false, status: res.status, message: json?.error?.message ?? "", retryAfter: Number(res.headers.get("retry-after")) || undefined };
  } catch (e) {
    return { ok: false, status: 0, message: (e as Error).name === "TimeoutError" ? "timeout" : "network" };
  }
}
