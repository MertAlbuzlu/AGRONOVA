// Diagnoses the Gemini connection with the key saved by the desktop app. Prints status and errors, never the key.
// Run: node scripts/diag-ai.cjs
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

console.log("Kayitli anahtar dosyasi var mi:", fs.existsSync(path.join(process.env.APPDATA, "AGRI BRAIN", "gemini-key.bin")));
const evalJs = `(async () => { const t = await window.agriAI.test(); const r = { connected: t.connected, source: t.source, error: t.error, model: t.model, models: (t.models || []).slice(0, 40) };
  if (t.connected) r.gen = await window.agriAI.generate({ contents: [{ role: 'user', parts: [{ text: 'Sadece TAMAM yaz.' }] }], generationConfig: { maxOutputTokens: 50 } }).then((x) => JSON.stringify(x).slice(0, 500)).catch((e) => 'HATA: ' + e.message);
  return r; })()`;
const electron = require("electron"); // path to the electron binary
const child = spawn(electron, ["."], { cwd: path.join(__dirname, ".."), env: { ...process.env, AGRI_SMOKE: path.join(process.env.TEMP, "agri-diag.png"), AGRI_SMOKE_EVAL: evalJs } });
const show = (d) => String(d).split(/\r?\n/).filter((l) => /SMOKE_EVAL|rror/.test(l)).forEach((l) => console.log(l));
child.stdout.on("data", show);
child.stderr.on("data", show);
child.on("exit", () => console.log("TESHIS BITTI"));
