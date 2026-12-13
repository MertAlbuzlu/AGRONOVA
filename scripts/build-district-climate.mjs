// Builds public/data/district-climate.json: 10-year climate (2016–2025), 2050 projection and history for all 973 districts,
// with the same source and method as the provinces (NASA POWER daily + FAO-56 Hargreaves + CMIP6 deltas), so districts
// work offline and never hit an API limit. Run after build-districts.mjs: node scripts/build-district-climate.mjs
// The calculation is imported from the app itself (src/domain/climateStats.ts; Node 24 strips the types).
import fs from "node:fs";
import { climateFromDaily } from "../src/domain/climateStats.ts";

const FIRST = 2016, LAST = 2025;
const out = "public/data/district-climate.json";
const partial = "scripts/raw/district-climate.partial.json"; // progress, so an interrupted run resumes
const districts = JSON.parse(fs.readFileSync("public/data/districts.geojson", "utf8")).features.map((f) => f.properties);
const deltas = JSON.parse(fs.readFileSync("public/data/provinces.json", "utf8")).cmip6Deltas;
const done = fs.existsSync(partial) ? JSON.parse(fs.readFileSync(partial, "utf8")) : {};

const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function getJson(url) {
  for (let t = 0; t < 10; t++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (res.ok) return res.json();
      console.warn(res.status, (await res.text()).slice(0, 120));
    } catch (e) { console.warn("network", e.cause?.code ?? e.message); }
    await sleep(15000 * (t + 1)); // NASA POWER answers 429 when pushed; back off
  }
  throw new Error("failed " + url);
}

// District-centre elevations (Open-Meteo elevation API, 100 points per call) for the same lapse-rate correction as provinces.
const elev = {};
for (let i = 0; i < districts.length; i += 100) {
  const part = districts.slice(i, i + 100);
  const j = await getJson(`https://api.open-meteo.com/v1/elevation?latitude=${part.map((d) => d.lat).join(",")}&longitude=${part.map((d) => d.lon).join(",")}`);
  part.forEach((d, k) => (elev[d.id] = j.elevation[k]));
}
console.log("elevations ok");

// NASA POWER data is gridded (MERRA-2, 0.5° × 0.625°): districts in the same cell share one request.
const cells = new Map();
const cellOf = (d) => `${Math.round(d.lat / 0.5)}:${Math.round(d.lon / 0.625)}`;
async function climateFor(d) {
  const key = cellOf(d);
  if (!cells.has(key)) cells.set(key, getJson(`https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M_MAX,T2M_MIN,PRECTOTCORR&community=AG&longitude=${d.lon}&latitude=${d.lat}&start=${FIRST}0101&end=${LAST}1231&format=JSON`));
  const j = await cells.get(key);
  const P = j.properties.parameter, cellElev = j.geometry.coordinates[2];
  const gap = elev[d.id] != null && cellElev != null ? cellElev - elev[d.id] : 0;
  const dT = gap > 600 ? 0.003 * gap : 0; // same rule as prepare-data.mjs (cell far above a low-lying centre)
  const days = Object.keys(P.T2M_MAX).flatMap((k) => {
    const tx = P.T2M_MAX[k], tn = P.T2M_MIN[k], p = P.PRECTOTCORR[k];
    if (tx <= -999 || tn <= -999 || p <= -999) return [];
    const date = new Date(Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8)));
    return [{ year: date.getUTCFullYear(), month: date.getUTCMonth(), doy: Math.floor((date - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86400000), tx: tx + dT, tn: tn + dT, p }];
  });
  return { ...climateFromDaily(days, d.lat, deltas), elev: elev[d.id], cellElev: Math.round(cellElev) };
}

const queue = districts.filter((d) => !done[d.id]);
console.log("to fetch", queue.length, "already done", Object.keys(done).length);
let n = 0;
await Promise.all(Array.from({ length: Number(process.env.CONCURRENCY) || 2 }, async () => {
  for (let d; (d = queue.shift()); ) {
    done[d.id] = await climateFor(d);
    if (++n % 25 === 0) { fs.writeFileSync(partial, JSON.stringify(done)); console.log(new Date().toLocaleTimeString(), "districts", Object.keys(done).length); }
  }
}));
fs.writeFileSync(partial, JSON.stringify(done));

// Coastal cells that are mostly sea have a small day–night temperature range, so Hargreaves ET₀ comes out far too low
// (Karataş: 575 mm vs 1 422 mm at the Adana centre). Below 75 % of the province value, use the province centre's ET₀.
const provinces = JSON.parse(fs.readFileSync("public/data/provinces.json", "utf8")).provinces;
const result = {};
let fixed = 0;
for (const d of districts) {
  const c = structuredClone(done[d.id]), pc = provinces[d.pid].climate;
  if (c.climate.now.annualEt0 < 0.75 * pc.now.annualEt0) {
    c.climate.now.annualEt0 = pc.now.annualEt0; c.climate.y2050.annualEt0 = pc.y2050.annualEt0; c.et0FromProvince = true; fixed++;
  }
  result[d.id] = c;
}
console.log("coastal ET0 taken from the province centre:", fixed);
fs.writeFileSync(out, JSON.stringify({
  source: `NASA POWER ${FIRST}-${LAST} at the district centre (ET0: FAO-56 Hargreaves); 2050: World Bank CCKP CMIP6 SSP2-4.5 monthly deltas; elevation: Open-Meteo`,
  generated: new Date().toISOString().slice(0, 10),
  districts: result,
}));
console.log("done", Object.keys(done).length, Math.round(fs.statSync(out).size / 1024), "KB");
