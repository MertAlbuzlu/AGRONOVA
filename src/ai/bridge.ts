// Where AI calls go: the desktop app's main process when present (API key and model choice stay there),
// otherwise straight to the Gemini REST API with the key from Settings (development in the browser).
import { buildBody, GEMINI_BASE, PREFERRED_MODELS, readText, type GenRequest } from "./gemini";

export interface AiStatus { connected: boolean; source: string | null; error: string | null; model?: string | null; models?: string[] }

declare global {
  interface Window {
    agriAI?: {
      test(): Promise<AiStatus>;
      setKey(key: string): Promise<AiStatus>;
      clearKey(): Promise<AiStatus>;
      setModel(model: string): Promise<AiStatus>;
      generate(body: unknown): Promise<unknown>;
    };
  }
}

export const desktopAI = () => (typeof window !== "undefined" ? window.agriAI ?? null : null);

// Stand-in "key" meaning "use the desktop connection"; never sent anywhere.
export const DESKTOP_KEY = "desktop-bridge";

export async function generate(apiKey: string, req: GenRequest): Promise<string> {
  const body = buildBody(req);
  const d = desktopAI();
  if (d) {
    try { return readText((await d.generate(body)) as Parameters<typeof readText>[0], !!req.schema); }
    catch (e) { throw new Error((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")); } // drop Electron's IPC prefix
  }
  const res = await fetch(`${GEMINI_BASE}/models/${PREFERRED_MODELS[0]}:generateContent`, {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": apiKey }, body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message ?? `Gemini HTTP ${res.status}`);
  return readText(json, !!req.schema);
}
