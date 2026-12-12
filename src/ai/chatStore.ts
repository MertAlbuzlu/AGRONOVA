// Saved AI conversations, kept on this computer (chats.json in the desktop app data folder, localStorage in a browser).
import type { ThreadMessage } from "../components/ChatThread";

export interface SavedChat { id: string; title: string; place?: string; updated: number; messages: ThreadMessage[] }

const KEY = "ab-chats";
const MAX_CHATS = 50; // shortcut: oldest chats are dropped past 50, add export/search if people need more

declare global { interface Window { agriChats?: { load(): Promise<string>; save(json: string): Promise<boolean> } } }

/** Desktop app: chats.json in the app data folder; browser: localStorage. */
export async function loadChatsAsync(): Promise<SavedChat[]> {
  const d = window.agriChats;
  if (!d) return loadChats();
  const json = await d.load();
  return loadChats({ getItem: () => json });
}
export function saveChatsAsync(chats: SavedChat[]) {
  const d = window.agriChats;
  if (!d) return saveChats(chats);
  void d.save(JSON.stringify(chats.slice(0, MAX_CHATS)));
}

export function loadChats(store: Pick<Storage, "getItem"> = localStorage): SavedChat[] {
  try {
    const v = JSON.parse(store.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((c) => c && typeof c.id === "string" && Array.isArray(c.messages)) : [];
  } catch {
    return []; // corrupt storage should not break the app
  }
}

export function saveChats(chats: SavedChat[], store: Pick<Storage, "setItem"> = localStorage) {
  store.setItem(KEY, JSON.stringify(chats.slice(0, MAX_CHATS)));
}

export const titleOf = (text: string) => (text.length > 48 ? text.slice(0, 47).trimEnd() + "…" : text);

/** Inserts or replaces a chat and keeps the most recently used first. */
export function upsertChat(chats: SavedChat[], chat: SavedChat): SavedChat[] {
  return [chat, ...chats.filter((c) => c.id !== chat.id)].slice(0, MAX_CHATS);
}

export const newChatId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function whenText(t: number, now = Date.now()) {
  const d = new Date(t), today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay ? d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}
