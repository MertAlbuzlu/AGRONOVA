// Claude access for the desktop app, in the main process: the renderer never sees a credential.
// Credential order: key saved in Settings (encrypted with Windows DPAPI via safeStorage) →
// ANTHROPIC_API_KEY → the Anthropic sign-in from `ant auth login` (the SDK finds it on its own).
const { app, ipcMain, safeStorage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const AnthropicMod = require("@anthropic-ai/sdk");
const Anthropic = AnthropicMod.default ?? AnthropicMod;

const MODEL = "claude-opus-5-5";
// Only these request fields may cross the bridge; the model is fixed.
const ALLOWED = ["model", "max_tokens", "system", "messages", "output_config", "betas", "fallbacks"];

const keyFile = () => path.join(app.getPath("userData"), "claude-key.bin");

function savedKey() {
  try {
    if (!safeStorage.isEncryptionAvailable() || !fs.existsSync(keyFile())) return null;
    return safeStorage.decryptString(fs.readFileSync(keyFile()));
  } catch {
    return null;
  }
}

let cached = null; // { client, source }
function current() {
  if (cached) return cached;
  const key = savedKey();
  if (key) cached = { client: new Anthropic({ apiKey: key }), source: "kayıtlı anahtar" };
  else if (process.env.ANTHROPIC_API_KEY) cached = { client: new Anthropic(), source: "ANTHROPIC_API_KEY" };
  else {
    try { cached = { client: new Anthropic(), source: "Anthropic oturumu (ant auth login)" }; }
    catch { return null; } // no credential anywhere
  }
  return cached;
}

function errText(e) {
  const m = (e && (e.error?.error?.message || e.message)) || String(e);
  if (/Could not resolve authentication/i.test(m)) return "Kimlik bilgisi bulunamadı";
  if (/credit balance is too low/i.test(m)) return "Anthropic hesabında kredi yok (Console > Billing)";
  if (/invalid x-api-key|authentication_error|401/i.test(m)) return "Anahtar geçersiz veya oturumun süresi dolmuş";
  return m;
}

// A free call (model list) proves the credential is accepted.
async function test() {
  const c = current();
  if (!c) return { connected: false, source: null, error: "Kimlik bilgisi bulunamadı" };
  try {
    await c.client.models.list({ limit: 1 });
    return { connected: true, source: c.source, error: null };
  } catch (e) {
    cached = null;
    return { connected: false, source: c.source, error: errText(e) };
  }
}

function register() {
  ipcMain.handle("ai:test", () => test());
  ipcMain.handle("ai:setKey", async (_e, key) => {
    if (typeof key !== "string" || !/^sk-ant-[\w-]{20,}$/.test(key.trim())) return { connected: false, source: null, error: "Anahtar 'sk-ant-' ile başlamalı" };
    if (!safeStorage.isEncryptionAvailable()) return { connected: false, source: null, error: "Bu bilgisayarda güvenli saklama kullanılamıyor" };
    fs.writeFileSync(keyFile(), safeStorage.encryptString(key.trim()));
    cached = null;
    return test();
  });
  ipcMain.handle("ai:clearKey", () => {
    try { fs.rmSync(keyFile(), { force: true }); } catch { /* already gone */ }
    cached = null;
    return test();
  });
  ipcMain.handle("ai:create", async (_e, params) => {
    const c = current();
    if (!c) throw new Error("Yapay zekâ bağlı değil: Ayarlar'dan bağlanın");
    const body = Object.fromEntries(Object.entries(params ?? {}).filter(([k]) => ALLOWED.includes(k)));
    if (body.model !== MODEL) throw new Error("izin verilmeyen model");
    body.max_tokens = Math.min(Number(body.max_tokens) || 4000, 16000);
    try {
      return JSON.parse(JSON.stringify(await c.client.beta.messages.create(body)));
    } catch (e) {
      throw new Error(errText(e));
    }
  });
}

module.exports = { register };
