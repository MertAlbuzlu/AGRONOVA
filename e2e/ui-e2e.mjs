// Runs e2e/ui-checks.js inside the real app through its self-check mode and prints a PASS/FAIL table.
// Usage: npm run build && node e2e/ui-e2e.mjs   (needs network for live weather and Groq; exit code 1 on any failure)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const evalCode = fs.readFileSync(new URL("./ui-checks.js", import.meta.url), "utf8");
const png = path.join(os.tmpdir(), "agri-e2e.png");
const electron = path.join("node_modules", ".bin", process.platform === "win32" ? "electron.cmd" : "electron");
// Windows: run through the shell with the command as one string (no separate args: avoids the DEP0190 warning)
const child = process.platform === "win32"
  ? spawn(`"${electron}" .`, { env: { ...process.env, AGRI_SMOKE: png, AGRI_SMOKE_EVAL: evalCode }, shell: true })
  : spawn(electron, ["."], { env: { ...process.env, AGRI_SMOKE: png, AGRI_SMOKE_EVAL: evalCode } });
let out = "";
child.stdout.on("data", (d) => (out += d));
child.stderr.on("data", (d) => (out += d));
const timer = setTimeout(() => child.kill(), 6 * 60 * 1000);
child.on("exit", () => {
  clearTimeout(timer);
  const line = out.split("\n").find((l) => l.includes("SMOKE_EVAL"));
  const renderer = out.split("\n").filter((l) => /\[renderer\] (error|warn)/.test(l)).map((l) => l.trim().slice(0, 220));
  if (!line) { console.log("E2E did not finish.\n" + out.slice(-2000)); process.exit(1); }
  const { results, console: msgs } = JSON.parse(line.slice(line.indexOf("{")));
  for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  [${r.area}] ${r.name}${r.detail ? "  — " + r.detail : ""}`);
  const all = [...new Set([...msgs, ...renderer])];
  console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed · console messages: ${all.length}`);
  all.forEach((m) => console.log("  " + m));
  fs.writeFileSync(path.join(os.tmpdir(), "agri-e2e.json"), JSON.stringify({ results, console: all }, null, 1));
  process.exit(results.every((r) => r.pass) && all.length === 0 ? 0 : 1);
});
