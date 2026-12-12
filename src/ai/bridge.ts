// Where Claude calls go: the desktop app's main process when present (credential stays there),
// otherwise the browser SDK with the key from Settings (development in the browser).
import type Anthropic from "@anthropic-ai/sdk";
import { client } from "./agent";

export interface AiStatus { connected: boolean; source: string | null; error: string | null }

declare global {
  interface Window {
    agriAI?: {
      test(): Promise<AiStatus>;
      setKey(key: string): Promise<AiStatus>;
      clearKey(): Promise<AiStatus>;
      create(params: unknown): Promise<unknown>;
    };
  }
}

export const desktopAI = () => (typeof window !== "undefined" ? window.agriAI ?? null : null);

// Stand-in "key" meaning "use the desktop connection"; never sent anywhere.
export const DESKTOP_KEY = "desktop-bridge";

export async function createMessage(apiKey: string, params: Anthropic.Beta.MessageCreateParamsNonStreaming): Promise<Anthropic.Beta.BetaMessage> {
  const d = desktopAI();
  if (d) {
    try { return (await d.create(params)) as Anthropic.Beta.BetaMessage; }
    catch (e) { throw new Error((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")); } // drop Electron's IPC prefix
  }
  return client(apiKey).beta.messages.create(params);
}
