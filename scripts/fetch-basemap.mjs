// Downloads the open-licence satellite base shipped with the app: NASA Blue Marble Next Generation (public domain,
// via NASA GIBS), zoom 5–8 over Türkiye and its surroundings. Bundled tiles mean the map works offline and has no
// licence restrictions. Run once: node scripts/fetch-basemap.mjs  → public/tiles/bluemarble/{z}/{x}/{y}.jpg
import fs from "node:fs";

const URL = (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg`;
const tx = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const ty = (lat, z) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };
// Wider box for the overview zooms, Türkiye itself at the most detailed level.
const BOXES = { 5: [16, 28, 54, 50], 6: [16, 28, 54, 50], 7: [20, 32, 50, 46], 8: [25, 35, 46, 43] }; // [lonW, latS, lonE, latN]

const jobs = [];
for (const [z, [w, s, e, n]] of Object.entries(BOXES)) {
  for (let x = tx(w, +z); x <= tx(e, +z); x++) for (let y = ty(n, +z); y <= ty(s, +z); y++) jobs.push([+z, x, y]);
}
console.log("tiles", jobs.length);
let bytes = 0, done = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let j; (j = jobs.shift()); ) {
    const [z, x, y] = j, file = `public/tiles/bluemarble/${z}/${x}/${y}.jpg`;
    if (fs.existsSync(file)) { done++; continue; }
    for (let t = 0; t < 5; t++) {
      try {
        const res = await fetch(URL(z, x, y), { signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error(String(res.status));
        const buf = Buffer.from(await res.arrayBuffer());
        fs.mkdirSync(`public/tiles/bluemarble/${z}/${x}`, { recursive: true });
        fs.writeFileSync(file, buf);
        bytes += buf.length; done++;
        break;
      } catch (e) { if (t === 4) console.warn("failed", z, x, y, e.message); await new Promise((r) => setTimeout(r, 2000 * (t + 1))); }
    }
  }
}));
console.log("done", done, "tiles,", Math.round(bytes / 1024 / 1024 * 10) / 10, "MB downloaded");
