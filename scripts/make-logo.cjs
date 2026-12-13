// Makes the app logo from the AGRONOVA artwork (scripts/raw/agronova-logo.webp): crops the emblem (sprout + globe,
// without the word mark), turns the cream background transparent and writes
//   public/logo.png  (512 px, top-bar logo and window icon)   build/icon.png (512 px, installer / exe icon).
// Run with Electron (it decodes WebP and has a canvas): npx electron scripts/make-logo.cjs
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "scripts/raw/agronova-logo.webp")).toString("base64");

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL("about:blank");
  const dataUrl = await win.webContents.executeJavaScript(`(async () => {
    const img = new Image();
    img.src = "data:image/webp;base64,${src}";
    await img.decode();
    const k = img.naturalWidth / 1254; // crop box measured on the 1254 px artwork: the emblem above the word mark
    const box = { x: 285 * k, y: 140 * k, s: 720 * k };
    const S = 512, c = document.createElement("canvas"); c.width = c.height = S;
    const g = c.getContext("2d");
    g.drawImage(img, box.x, box.y, box.s, box.s, 0, 0, S, S);
    const d = g.getImageData(0, 0, S, S), px = d.data;
    // background colour sampled from the corner; fade pixels close to it to transparent (soft edge)
    const bg = [px[0], px[1], px[2]];
    for (let i = 0; i < px.length; i += 4) {
      const dist = Math.hypot(px[i] - bg[0], px[i + 1] - bg[1], px[i + 2] - bg[2]);
      px[i + 3] = Math.round(255 * Math.max(0, Math.min(1, (dist - 18) / 40)));
    }
    g.putImageData(d, 0, 0);
    return c.toDataURL("image/png");
  })()`);
  const png = Buffer.from(dataUrl.split(",")[1], "base64");
  fs.mkdirSync(path.join(root, "build"), { recursive: true });
  fs.writeFileSync(path.join(root, "public/logo.png"), png);
  fs.writeFileSync(path.join(root, "build/icon.png"), png);
  console.log("logo written", png.length, "bytes");
  app.quit();
});
