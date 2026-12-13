// AGRI BRAIN desktop shell: serves the built app (dist/) over a private app:// scheme
// so fetch() of local data files works, and keeps the renderer sandboxed.
const { app, BrowserWindow, Menu, net, protocol, shell } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const ai = require("./groq.cjs");
const fs = require("node:fs");
const { ipcMain } = require("electron");

const DIST = path.join(__dirname, "..", "dist");
// Only the app's own files plus the live data / AI services it calls.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // Leaflet and React set inline styles
  "img-src 'self' data: https://server.arcgisonline.com", // Esri relief / imagery base map tiles
  "connect-src 'self' https://api.open-meteo.com https://rest.isric.org", // district climate ships with the app; Groq is called from the main process
].join("; ");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

function createWindow() {
  const win = new BrowserWindow({
    width: Number(process.env.AGRI_SMOKE_W) || 1440, // AGRI_SMOKE_W: self-check at another window width
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: "AGRI BRAIN",
    icon: path.join(DIST, "logo.png"), // AGRONOVA emblem: window and taskbar icon
    backgroundColor: "#f3f6f2",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "preload.cjs") },
  });
  // Links (e.g. data sources) open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("app://")) e.preventDefault();
  });
  win.loadURL("app://agri/index.html");
  if (process.env.AGRI_SMOKE) smokeTest(win, process.env.AGRI_SMOKE);
}

// Self-check used in development: AGRI_SMOKE=<png path> loads the app, waits for live data,
// prints what rendered, saves a screenshot and quits.
function smokeTest(win, png) {
  win.webContents.on("console-message", (e) => console.log("[renderer]", e.level, e.message));
  win.webContents.once("did-finish-load", async () => {
    await new Promise((r) => setTimeout(r, 8000));
    const info = await win.webContents.executeJavaScript(
      "({ provinces: document.querySelectorAll('.leaflet-overlay-pane path').length, live: document.querySelector('.live')?.textContent ?? null, error: document.querySelector('.error')?.textContent ?? null, hottest: document.querySelector('.rank li')?.textContent ?? null })"
    );
    console.log("SMOKE", JSON.stringify(info));
    if (process.env.AGRI_SMOKE_BASEMAP) {
      await win.webContents.executeJavaScript(`[...document.querySelectorAll('.basemaps button')].find(b => b.textContent === ${JSON.stringify(process.env.AGRI_SMOKE_BASEMAP)})?.click()`);
    }
    if (process.env.AGRI_SMOKE_PROVINCE) {
      // select a province through the real dropdown, like a user would
      await win.webContents.executeJavaScript(`(() => { const s = document.querySelector('.ilsec select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(process.env.AGRI_SMOKE_PROVINCE)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await new Promise((r) => setTimeout(r, 2500));
      await win.webContents.executeJavaScript("document.querySelector('.pdetail h4')?.scrollIntoView({ block: 'center' })");
      await new Promise((r) => setTimeout(r, 800));
      await new Promise((r) => setTimeout(r, 2500)); // let base map tiles load after the zoom
      console.log("SMOKE_PROVINCE", JSON.stringify(await win.webContents.executeJavaScript("({ tiles: document.querySelectorAll('.leaflet-tile-loaded').length, top4: [...document.querySelectorAll('.t4 b')].map(b => b.textContent), green: document.querySelectorAll('.plist.green .prow').length, red: document.querySelectorAll('.plist.red .prow').length, detail: document.querySelector('.pdetail .pd-head')?.textContent })")));
    }
    // AGRI_SMOKE_CLICKS="Ürünler|Buğday": click buttons by visible text, in order
    for (const text of (process.env.AGRI_SMOKE_CLICKS ?? "").split("|").filter(Boolean)) {
      const ok = await win.webContents.executeJavaScript(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim().includes(${JSON.stringify(text)})); b?.click(); return !!b; })()`);
      console.log("SMOKE_CLICK", text, ok);
      await new Promise((r) => setTimeout(r, 1800));
    }
    if (process.env.AGRI_SMOKE_EVAL) console.log("SMOKE_EVAL", JSON.stringify(await win.webContents.executeJavaScript(process.env.AGRI_SMOKE_EVAL)));
    require("node:fs").writeFileSync(png, (await win.webContents.capturePage()).toPNG());
    app.quit();
  });
}

app.whenReady().then(() => {
  protocol.handle("app", (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST + path.sep)) return new Response("Not found", { status: 404 }); // no path traversal
    return net.fetch(pathToFileURL(file).toString()).then((res) => {
      const headers = new Headers(res.headers);
      headers.set("Content-Security-Policy", CSP);
      return new Response(res.body, { status: res.status, headers });
    });
  });
  Menu.setApplicationMenu(null);
  ai.register();
  // Saved AI chats live in a file in the app's data folder (the page's localStorage did not survive restarts).
  const chatsFile = path.join(app.getPath("userData"), "chats.json");
  ipcMain.handle("chats:load", () => { try { return fs.readFileSync(chatsFile, "utf8"); } catch { return "[]"; } });
  ipcMain.handle("chats:save", (_e, json) => {
    if (typeof json !== "string" || json.length > 5_000_000) return false;
    try { JSON.parse(json); } catch { return false; }
    fs.writeFileSync(chatsFile, json);
    return true;
  });
  // Data cache and preferences (src/services/store.ts): in memory, written to store.json at most every 2 s and on quit.
  const storeFile = path.join(app.getPath("userData"), "store.json");
  let store = {};
  try { store = JSON.parse(fs.readFileSync(storeFile, "utf8")); } catch { store = {}; }
  let pending = null;
  const flush = () => { if (pending) { clearTimeout(pending); pending = null; } try { fs.writeFileSync(storeFile, JSON.stringify(store)); } catch { /* disk full: keep in memory */ } };
  const KEY = /^[\w:.-]{1,80}$/;
  ipcMain.on("store:get", (e, key) => { e.returnValue = typeof key === "string" && KEY.test(key) ? store[key] ?? null : null; });
  ipcMain.on("store:set", (_e, key, value) => {
    if (typeof key !== "string" || !KEY.test(key) || typeof value !== "string" || value.length > 2_000_000) return;
    store[key] = value;
    const total = Object.values(store).reduce((s, v) => s + v.length, 0);
    if (total > 20_000_000) for (const k of Object.keys(store)) if (k.startsWith("om-") && k !== key) { delete store[k]; break; } // keep it bounded
    if (!pending) pending = setTimeout(flush, 2000);
  });
  app.on("before-quit", flush);
  createWindow();
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on("window-all-closed", () => process.platform !== "darwin" && app.quit());
