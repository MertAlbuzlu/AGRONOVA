// Gemini access for the desktop app, in the main process: the page never sees the API key.
// Key order: key saved in Settings (encrypted with Windows DPAPI via safeStorage) → GEMINI_API_KEY → GOOGLE_API_KEY.
// The model is picked from the models this key can use (preferred stable Flash models first) and can be changed in Settings.
const { app, ipcMain, safeStorage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const PREFERRED = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"]; // keep in sync with src/ai/gemini.ts
const ALLOWED_BODY = ["systemInstruction", "contents", "generationConfig"];

const keyFile = () => path.join(app.getPath("userData"), "gemini-key.bin");
const configFile = () => path.join(app.getPath("userData"), "ai-config.json");

function savedKey() {
  try {
    if (!safeStorage.isEncryptionAvailable() || !fs.existsSync(keyFile())) return null;
    return safeStorage.decryptString(fs.readFileSync(keyFile()));
  } catch {
    return null;
  }
}
function credential() {
  const k = savedKey();
  if (k) return { key: k, source: "kayıtlı anahtar" };
  if (process.env.GEMINI_API_KEY) return { key: process.env.GEMINI_API_KEY, source: "GEMINI_API_KEY" };
  if (process.env.GOOGLE_API_KEY) return { key: process.env.GOOGLE_API_KEY, source: "GOOGLE_API_KEY" };
  return null;
}
const readConfig = () => { try { return JSON.parse(fs.readFileSync(configFile(), "utf8")); } catch { return {}; } };
const writeConfig = (c) => fs.writeFileSync(configFile(), JSON.stringify(c));

function errText(status, json) {
  const m = json?.error?.message ?? `HTTP ${status}`;
  const reason = json?.error?.details?.find?.((d) => d.reason)?.reason;
  if (reason === "API_KEY_INVALID" || /API key not valid/i.test(m)) return "Anahtar geçersiz";
  if (status === 429) return "Gemini kota sınırı aşıldı, biraz sonra tekrar deneyin";
  if (status === 403) return "Bu anahtarın Gemini API erişimi yok";
  if (status === 503 || /high demand|overloaded|UNAVAILABLE/i.test(m)) return "Gemini şu an çok yoğun, birkaç saniye sonra tekrar deneyin";
  return m;
}

async function call(url, key, init = {}) {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", "x-goog-api-key": key, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(120000) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(errText(res.status, json)), { status: res.status });
  return json;
}

let state = { models: [], model: null }; // filled by test()

// Lists the models this key can use for generateContent (free call) and picks one.
async function test() {
  const c = credential();
  if (!c) return { connected: false, source: null, error: "Gemini API anahtarı yok", model: null, models: [] };
  try {
    const json = await call(`${BASE}/models?pageSize=1000`, c.key);
    const models = (json.models ?? []).filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, "")).filter((n) => /^gemini/.test(n));
    const wanted = readConfig().model;
    const model = models.includes(wanted) ? wanted : PREFERRED.find((p) => models.includes(p)) ?? models.find((n) => /flash/.test(n)) ?? models[0] ?? null;
    state = { models, model };
    if (!model) return { connected: false, source: c.source, error: "Bu anahtarla kullanılabilen Gemini modeli yok", model: null, models };
    return { connected: true, source: c.source, error: null, model, models };
  } catch (e) {
    return { connected: false, source: c.source, error: e.message, model: null, models: [] };
  }
}

function register() {
  ipcMain.handle("ai:test", () => test());
  ipcMain.handle("ai:setKey", async (_e, key) => {
    // Google key formats vary (AIza…, newer ones may contain dots); only reject what clearly is not a key.
    if (typeof key !== "string" || !/^[\w.-]{20,}$/.test(key.trim())) return { connected: false, source: null, error: "Geçerli bir Gemini API anahtarı girin", models: [] };
    if (!safeStorage.isEncryptionAvailable()) return { connected: false, source: null, error: "Bu bilgisayarda güvenli saklama kullanılamıyor", models: [] };
    fs.writeFileSync(keyFile(), safeStorage.encryptString(key.trim()));
    return test();
  });
  ipcMain.handle("ai:clearKey", () => {
    try { fs.rmSync(keyFile(), { force: true }); } catch { /* already gone */ }
    return test();
  });
  ipcMain.handle("ai:setModel", async (_e, model) => {
    if (!state.models.includes(model)) return { ...(await test()), error: "Bu model kullanılamıyor" };
    writeConfig({ ...readConfig(), model });
    return test();
  });
  ipcMain.handle("ai:generate", async (_e, body) => {
    const c = credential();
    if (!c) throw new Error("Yapay zekâ bağlı değil: Ayarlar'dan Gemini anahtarı girin");
    if (!state.model) { const t = await test(); if (!t.connected) throw new Error(t.error); }
    const clean = Object.fromEntries(Object.entries(body ?? {}).filter(([k]) => ALLOWED_BODY.includes(k)));
    clean.generationConfig = { ...(clean.generationConfig ?? {}), maxOutputTokens: Math.min(Number(clean.generationConfig?.maxOutputTokens) || 4000, 16000) };
    // Google's busy errors (503, sometimes 500) are temporary: retry the chosen model once, then try the other preferred models.
    const order = [state.model, state.model, ...PREFERRED.filter((m) => m !== state.model && state.models.includes(m))];
    let last;
    for (const [i, model] of order.entries()) {
      try { return await call(`${BASE}/models/${model}:generateContent`, c.key, { method: "POST", body: JSON.stringify(clean) }); }
      catch (e) {
        last = e;
        if (e.status !== 503 && e.status !== 500) throw e;
        await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 500));
      }
    }
    throw last;
  });
}

module.exports = { register };
