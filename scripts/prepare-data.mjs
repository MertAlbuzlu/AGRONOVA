// Builds public/data/*.json from real open data. Run: node scripts/prepare-data.mjs <path-to-geoBoundaries-TUR-ADM1_simplified.geojson>
// 1) Province shapes (geoBoundaries, CC BY-SA 2.0 / OSM) -> rounded + centroid
// 2) Climate normals 2022-2025 (Open-Meteo Historical / ERA5) per province
// 3) 2046-2050 projection (Open-Meteo Climate API, CMIP6 EC_Earth3P_HR) per province
import fs from "node:fs";

const src = process.argv[2];
if (!src) throw new Error("geojson path required");
const out = "public/data";
fs.mkdirSync(out, { recursive: true });

const geo = JSON.parse(fs.readFileSync(src, "utf8"));
const r = (n) => Math.round(n * 1000) / 1000;
const roundCoords = (c) => (typeof c[0] === "number" ? [r(c[0]), r(c[1])] : c.map(roundCoords));

// Area-weighted centroid of the largest ring.
function centroid(geom) {
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  let best = null, bestA = 0;
  for (const p of polys) {
    const ring = p[0];
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[i + 1];
      const f = x1 * y2 - x2 * y1;
      a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
    }
    if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = [cx / (3 * a), cy / (3 * a)]; }
  }
  return [r(best[1]), r(best[0])]; // [lat, lon]
}

const provinces = geo.features.map((f, i) => {
  const [lat, lon] = centroid(f.geometry);
  return { id: i, name: f.properties.shapeName, iso: f.properties.shapeISO, lat, lon };
});
const shapes = {
  type: "FeatureCollection",
  features: geo.features.map((f, i) => ({
    type: "Feature",
    properties: { id: i, name: f.properties.shapeName },
    geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) },
  })),
};
fs.writeFileSync(`${out}/provinces.geojson`, JSON.stringify(shapes));
console.log("shapes ok", provinces.length);
// Write the province list right away so the app (live map) works before the climate fetch finishes.
if (!fs.existsSync(`${out}/provinces.json`))
  fs.writeFileSync(`${out}/provinces.json`, JSON.stringify({ source: "geoBoundaries TUR ADM1 (OSM, CC BY-SA 2.0)", generated: new Date().toISOString().slice(0, 10), provinces: provinces.map((p) => ({ ...p, climate: null })) }));

const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function getJson(url) {
  for (let t = 0; t < 24; t++) {
    let status = 0;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (res.ok) return res.json();
      status = res.status;
      console.warn(new Date().toLocaleTimeString(), status, await res.text());
    } catch (e) {
      console.warn(new Date().toLocaleTimeString(), "network", e.cause?.code ?? e.message); // DNS/timeout: retry, don't crash
    }
    await sleep(status === 429 ? 10 * 60000 : 30000);
  }
  throw new Error("failed " + url);
}

// Summaries from daily arrays.
function summarize(d, years) {
  const n = d.time.length;
  let tsum = 0, p = 0, et0 = 0, gdd = 0, frost = 0, hot = 0, minT = 99;
  for (let i = 0; i < n; i++) {
    const tx = d.temperature_2m_max[i], tn = d.temperature_2m_min[i];
    if (tx == null || tn == null) continue;
    const tm = (tx + tn) / 2;
    tsum += tm; p += d.precipitation_sum[i] ?? 0;
    if (d.et0_fao_evapotranspiration) et0 += d.et0_fao_evapotranspiration[i] ?? 0;
    gdd += Math.max(0, tm - 10);
    if (tn < 0) frost++;
    if (tx >= 35) hot++;
    minT = Math.min(minT, tn);
  }
  const k = 1 / years;
  return {
    meanTemp: +(tsum / n).toFixed(1),
    annualPrecip: Math.round(p * k),
    annualEt0: d.et0_fao_evapotranspiration ? Math.round(et0 * k) : null,
    gdd10: Math.round(gdd * k),
    frostDays: Math.round(frost * k),
    hotDays: Math.round(hot * k),
    absMin: +minT.toFixed(1),
  };
}

// Resumable: finished batches are kept in a cache file (Open-Meteo free tier has an hourly limit).
const cacheFile = process.env.CLIMATE_CACHE ?? "scripts/.climate-cache.json";
const climate = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
const batch = 10;
for (let i = 0; i < provinces.length; i += batch) {
  const b = provinces.slice(i, i + batch);
  if (b.every((p) => climate[p.id])) continue;
  const lat = b.map((p) => p.lat).join(","), lon = b.map((p) => p.lon).join(",");
  const hist = await getJson(
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=2022-01-01&end_date=2025-12-31&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration&timezone=Europe%2FIstanbul`
  );
  await sleep(4000);
  const fut = await getJson(
    `https://climate-api.open-meteo.com/v1/climate?latitude=${lat}&longitude=${lon}&start_date=2046-01-01&end_date=2050-12-31&models=EC_Earth3P_HR&daily=temperature_2m_max,temperature_2m_min,precipitation_sum`
  );
  const ha = Array.isArray(hist) ? hist : [hist], fa = Array.isArray(fut) ? fut : [fut];
  b.forEach((p, j) => {
    climate[p.id] = { now: summarize(ha[j].daily, 4), y2050: summarize(fa[j].daily, 5) };
  });
  fs.writeFileSync(cacheFile, JSON.stringify(climate));
  console.log("climate", i + b.length);
  await sleep(4000);
}

fs.writeFileSync(
  `${out}/provinces.json`,
  JSON.stringify({
    source: "geoBoundaries TUR ADM1 (OSM, CC BY-SA 2.0); Open-Meteo ERA5 2022-2025; Open-Meteo CMIP6 EC_Earth3P_HR 2046-2050",
    generated: new Date().toISOString().slice(0, 10),
    provinces: provinces.map((p) => ({ ...p, climate: climate[p.id] })),
  })
);
console.log("done");
