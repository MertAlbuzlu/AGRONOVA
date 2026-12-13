// Small persistent key–value store for the data cache and preferences.
// Desktop app: a file in the app's data folder via the main process (the page's localStorage under the app:// protocol
// is not kept across restarts — measured: a key written in one launch is gone in the next). Browser: localStorage.
declare global { interface Window { agriStore?: { get(key: string): string | null; set(key: string, value: string): void } } }

const desktop = () => (typeof window !== "undefined" ? window.agriStore ?? null : null);

export function storeGet(key: string): string | null {
  try { return desktop()?.get(key) ?? (typeof localStorage !== "undefined" ? localStorage.getItem(key) : null); } catch { return null; }
}
export function storeSet(key: string, value: string): void {
  try { const d = desktop(); if (d) d.set(key, value); else localStorage.setItem(key, value); } catch { /* quota or no storage: keep running */ }
}
