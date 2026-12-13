// Groq access for the desktop app, in the main process: the page never sees the API key.
// Key order: key saved in Settings (encrypted with Windows DPAPI via safeStorage) → GROQ_API_KEY (environment or .env).
// Model order: model chosen in Settings → GROQ_MODEL → first of PREFERRED the key can use (so a retired model is replaced automatically).
// Free-tier friendly: answers are cached for 15 minutes, identical requests in flight are shared, and after a 429
// no request is sent until Groq's retry-after has passed (no retry loops). Errors go back as data for the page to word.
const { app, ipcMain, safeStorage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

// GROQ_BASE_URL lets a public build talk to your own backend/proxy that holds the key (an exe cannot keep a key secret).
const base = () => {
  const u = process.env.GROQ_BASE_URL;
  return u && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(u) ? u.replace(/\/$/, "") : "https://api.groq.com/openai/v1";
};
const PREFERRED = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"]; // keep in sync with src/ai/groq.ts
const ALLOWED_BODY = ["model", "messages", "max_completion_tokens", "temperature", "response_format", "include_reasoning", "reasoning_effort", "reasoning_format"];
const NOT_CHAT = /whisper|tts|orpheus|playai|guard|distil/i;
const TIMEOUT_MS = 25000; // a live demo should not hang for a minute; the page falls back to rules
const CACHE_MS = 15 * 60 * 1000;

const keyFile = () => path.join(app.getPath("userData"), "groq-key.bin");
const configFile = () => path.join(app.getPath("userData"), "ai-config.json");

// .env support (GROQ_API_KEY, GROQ_MODEL, GROQ_BASE_URL only): project folder in development, the app data folder always.
// Real environment variables win. .env is git-ignored and not packaged into the exe.
function loadDotEnv() {
  const files = [path.join(app.getPath("userData"), ".env")];
  if (!app.isPackaged) files.unshift(path.join(app.getAppPath(), ".env"));
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*(GROQ_API_KEY|GROQ_MODEL|GROQ_BASE_URL)\s*=\s*"?([^"#\r\n]*?)"?\s*$/);
      if (m && !process.env[m[1]] && m[2]) process.env[m[1]] = m[2];
    }
  }
}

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
  if (process.env.GROQ_API_KEY) return { key: process.env.GROQ_API_KEY, source: "GROQ_API_KEY" };
  return null;
}
const readConfig = () => { try { return JSON.parse(fs.readFileSync(configFile(), "utf8")); } catch { return {}; } };
const writeConfig = (c) => fs.writeFileSync(configFile(), JSON.stringify(c));

async function request(url, key, init = {}) {
  let res;
  try {
    res = await fetch(url, { ...init, headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    return { ok: false, status: 0, message: e?.name === "TimeoutError" ? "timeout" : "network" };
  }
  const json = await res.json().catch(() => null);
  if (res.ok) return { ok: true, json };
  const ra = Number(res.headers.get("retry-after"));
  return { ok: false, status: res.status, message: json?.error?.message ?? "", retryAfter: Number.isFinite(ra) && ra > 0 ? ra : undefined };
}

let state = { models: [], model: null }; // filled by test()

// Lists the chat models this key can use (free call) and picks one.
async function test() {
  const c = credential();
  if (!c) return { connected: false, source: null, error: "Groq API anahtarı yok", model: null, models: [] };
  const r = await request(`${base()}/models`, c.key);
  if (!r.ok) {
    const error = r.status === 401 ? "Anahtar geçersiz" : r.status === 0 ? "Groq'a ulaşılamadı (internet bağlantısını kontrol edin)" : r.message || `HTTP ${r.status}`;
    return { connected: false, source: c.source, error, model: null, models: [] };
  }
  const models = (r.json?.data ?? []).filter((m) => m.active !== false && !NOT_CHAT.test(m.id)).map((m) => m.id).sort();
  const wanted = [readConfig().model, process.env.GROQ_MODEL].filter(Boolean);
  const model = wanted.find((w) => models.includes(w)) ?? PREFERRED.find((p) => models.includes(p)) ?? models[0] ?? null;
  state = { models, model };
  if (!model) return { connected: false, source: c.source, error: "Bu anahtarla kullanılabilen Groq modeli yok", model: null, models };
  const note = process.env.GROQ_MODEL && !models.includes(process.env.GROQ_MODEL) ? `GROQ_MODEL (${process.env.GROQ_MODEL}) bulunamadı, ${model} kullanılıyor` : null;
  return { connected: true, source: c.source, error: note, model, models };
}

let cooldown = { until: 0, daily: false, message: "" };
const cache = new Map(); // body JSON → { at, json }
const inflight = new Map(); // body JSON → Promise

async function generate(body) {
  const c = credential();
  if (!c) return { ok: false, status: 401, message: "no-key" };
  if (!state.model) { const t = await test(); if (!t.connected) return { ok: false, status: 0, message: t.error ?? "network" }; }
  const clean = Object.fromEntries(Object.entries(body ?? {}).filter(([k]) => ALLOWED_BODY.includes(k)));
  if (!Array.isArray(clean.messages) || !clean.messages.length) return { ok: false, status: 400, message: "Boş istek" };
  if (!state.models.includes(clean.model)) clean.model = state.model;
  clean.max_completion_tokens = Math.min(Number(clean.max_completion_tokens) || 1500, 4000);

  const wait = cooldown.until - Date.now();
  if (wait > 0) return { ok: false, status: 429, message: cooldown.message, retryAfter: Math.ceil(wait / 1000), cooled: true };

  const k = JSON.stringify(clean);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ok: true, json: hit.json, cached: true };
  if (inflight.has(k)) return inflight.get(k);

  const run = (async () => {
    const send = () => request(`${base()}/chat/completions`, c.key, { method: "POST", body: k });
    let r = await send();
    // One retry only: a short per-minute wait, or a temporary server error.
    if (!r.ok && ((r.status === 429 && (r.retryAfter ?? 99) <= 3) || [498, 500, 502, 503].includes(r.status))) {
      await new Promise((ok) => setTimeout(ok, r.status === 429 ? r.retryAfter * 1000 + 300 : 1500));
      r = await send();
    }
    if (r.ok) {
      cache.set(k, { at: Date.now(), json: r.json });
      if (cache.size > 100) cache.delete(cache.keys().next().value);
    } else if (r.status === 429) {
      const daily = /per day|\(RPD\)|\(TPD\)/i.test(r.message) || (r.retryAfter ?? 0) > 600;
      cooldown = { until: Date.now() + (r.retryAfter ?? (daily ? 3600 : 20)) * 1000, daily, message: r.message };
    }
    return r;
  })();
  inflight.set(k, run);
  try { return await run; } finally { inflight.delete(k); }
}

function register() {
  loadDotEnv();
  ipcMain.handle("ai:test", () => test());
  ipcMain.handle("ai:setKey", async (_e, key) => {
    if (typeof key !== "string" || !/^[\w.-]{20,}$/.test(key.trim())) return { connected: false, source: null, error: "Geçerli bir Groq API anahtarı girin (gsk_ ile başlar)", models: [] };
    if (!safeStorage.isEncryptionAvailable()) return { connected: false, source: null, error: "Bu bilgisayarda güvenli saklama kullanılamıyor", models: [] };
    fs.writeFileSync(keyFile(), safeStorage.encryptString(key.trim()));
    cooldown = { until: 0, daily: false, message: "" };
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
  ipcMain.handle("ai:generate", (_e, body) => generate(body));
}

module.exports = { register };
