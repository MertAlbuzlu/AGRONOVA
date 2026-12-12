// Builds public/data/*.json from real open data. Run: node scripts/prepare-data.mjs <path-to-geoBoundaries-TUR-ADM1_simplified.geojson>
// 1) Province shapes: geoBoundaries TUR ADM1 (OSM, CC BY-SA 2.0) -> rounded + centroid
// 2) Climate normals 2022-2025: NASA POWER daily (T2M_MAX, T2M_MIN, PRECTOTCORR); ET0 by FAO-56 Hargreaves (eq. 52)
// 3) 2050 projection: delta-change method. World Bank CCKP CMIP6 multi-model median, SSP2-4.5,
//    monthly change 2040-2059 vs 1995-2014 (tasmax/tasmin additive, precipitation ratio) applied to the same daily series.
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
fs.writeFileSync(`${out}/provinces.geojson`, JSON.stringify({
  type: "FeatureCollection",
  features: geo.features.map((f, i) => ({
    type: "Feature",
    properties: { id: i, name: f.properties.shapeName },
    geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) },
  })),
}));
console.log("shapes ok", provinces.length);

const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function getJson(url) {
  for (let t = 0; t < 8; t++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (res.ok) return res.json();
      console.warn(new Date().toLocaleTimeString(), res.status, (await res.text()).slice(0, 200));
    } catch (e) {
      console.warn(new Date().toLocaleTimeString(), "network", e.cause?.code ?? e.message); // retry, don't crash
    }
    await sleep(10000 * (t + 1));
  }
  throw new Error("failed " + url);
}

// FAO-56 eq. 21: extraterrestrial radiation Ra (MJ m-2 day-1).
function ra(latDeg, doy) {
  const phi = (latDeg * Math.PI) / 180;
  const dr = 1 + 0.033 * Math.cos((2 * Math.PI * doy) / 365);
  const d = 0.409 * Math.sin((2 * Math.PI * doy) / 365 - 1.39);
  const ws = Math.acos(-Math.tan(phi) * Math.tan(d));
  return ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.sin(ws));
}
// FAO-56 eq. 52 (Hargreaves), mm/day.
const hargreaves = (tx, tn, raMJ) => Math.max(0, 0.0023 * ((tx + tn) / 2 + 17.8) * Math.sqrt(Math.max(0, tx - tn)) * 0.408 * raMJ);

// days: [{ month (1-12), doy, tx, tn, p }]
function summarize(days, lat, years) {
  let tsum = 0, p = 0, et0 = 0, gdd = 0, frost = 0, hot = 0, minT = 99;
  for (const d of days) {
    const tm = (d.tx + d.tn) / 2;
    tsum += tm; p += d.p; et0 += hargreaves(d.tx, d.tn, ra(lat, d.doy));
    gdd += Math.max(0, tm - 10);
    if (d.tn < 0) frost++;
    if (d.tx >= 35) hot++;
    minT = Math.min(minT, d.tn);
  }
  const k = 1 / years;
  return {
    meanTemp: +(tsum / days.length).toFixed(1),
    annualPrecip: Math.round(p * k),
    annualEt0: Math.round(et0 * k),
    gdd10: Math.round(gdd * k),
    frostDays: Math.round(frost * k),
    hotDays: Math.round(hot * k),
    absMin: +minT.toFixed(1),
  };
}

// CMIP6 monthly deltas for Türkiye (World Bank CCKP).
const cckp = (period) =>
  getJson(`https://cckpapi.worldbank.org/cckp/v1/cmip6-x0.25_climatology_tasmax,tasmin,pr_climatology_monthly_${period}_ensemble_all_mean/TUR?_format=json`).then((j) => j.data);
const [base, fut] = await Promise.all([cckp("1995-2014_median_historical"), cckp("2040-2059_median_ssp245")]);
const monthly = (d, v) => Object.keys(d[v].TUR).sort().map((k) => d[v].TUR[k]);
const [bx, bn, bp] = ["tasmax", "tasmin", "pr"].map((v) => monthly(base, v));
const [fx, fn, fp] = ["tasmax", "tasmin", "pr"].map((v) => monthly(fut, v));
const delta = bx.map((_, m) => ({ dx: fx[m] - bx[m], dn: fn[m] - bn[m], pr: bp[m] > 0 ? fp[m] / bp[m] : 1 }));
console.log("cmip6 deltas", delta.map((d, m) => `${m + 1}:+${d.dx.toFixed(1)}/${Math.round((d.pr - 1) * 100)}%`).join(" "));

const YEARS = 4;
async function climateFor(p) {
  const j = await getJson(
    `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M_MAX,T2M_MIN,PRECTOTCORR&community=AG&longitude=${p.lon}&latitude=${p.lat}&start=20220101&end=20251231&format=JSON`
  );
  const P = j.properties.parameter;
  // NASA POWER cells are ~50 km wide. Where a cell's mean elevation is far above the coastal capital
  // (e.g. Rize: cell 936 m, city 63 m) shift temperatures toward the capital (empirical 3 °C/km); elsewhere the
  // cell already matches long-term station normals (checked against MGM 1991-2020), so leave it.
  const cellElev = j.geometry.coordinates[2];
  const gap = p.elev != null && cellElev != null ? cellElev - p.elev : 0;
  const dT = gap > 600 ? 0.003 * gap : 0; // 3 °C/km: calibrated so Rize and Mersin land near MGM normals
  p.cellElev = Math.round(cellElev);
  const days = Object.keys(P.T2M_MAX).flatMap((k) => {
    const tx = P.T2M_MAX[k], tn = P.T2M_MIN[k], pr = P.PRECTOTCORR[k];
    if (tx <= -999 || tn <= -999 || pr <= -999) return []; // NASA POWER fill value
    const date = new Date(Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8)));
    const doy = Math.floor((date - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86400000);
    return [{ month: date.getUTCMonth(), doy, tx: tx + dT, tn: tn + dT, p: pr }];
  });
  const future = days.map((d) => ({ ...d, tx: d.tx + delta[d.month].dx, tn: d.tn + delta[d.month].dn, p: d.p * delta[d.month].pr }));
  return { now: summarize(days, p.lat, YEARS), y2050: summarize(future, p.lat, YEARS) };
}

// Climate and live weather use the provincial capital (il merkezi): farming happens in the lowlands
// and coast, while the polygon centroid of e.g. Giresun or Rize falls in the mountains.
const norm = (s) => s.replace(/ İli$/, "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");
const ALIAS = { Kocaeli: "İzmit", Sakarya: "Adapazarı", Hatay: "Antakya" };
async function capitalOf(p) {
  for (const q of [ALIAS[p.name], p.name].filter(Boolean)) {
    const j = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=10&language=tr&countryCode=TR`);
    const hit = (j.results ?? []).find((r) => ["PPLA", "PPLC"].includes(r.feature_code) && norm(r.admin1 ?? "") === norm(p.name));
    if (hit) return [r(hit.latitude), r(hit.longitude), hit.elevation ?? null];
  }
  console.warn("no capital for", p.name, "- using centroid");
  return [p.lat, p.lon, null];
}
for (const p of provinces) {
  [p.cLat, p.cLon] = [p.lat, p.lon]; // keep centroid
  [p.lat, p.lon, p.elev] = await capitalOf(p);
}
console.log("capitals ok");

const climate = {};
const queue = [...provinces];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let p; (p = queue.shift()); ) {
    climate[p.id] = await climateFor(p);
    console.log("climate", Object.keys(climate).length, p.name);
  }
}));

fs.writeFileSync(`${out}/provinces.json`, JSON.stringify({
  source: "geoBoundaries TUR ADM1 (OSM, CC BY-SA 2.0); NASA POWER 2022-2025 (ET0: FAO-56 Hargreaves); World Bank CCKP CMIP6 SSP2-4.5 2040-2059 monthly deltas",
  generated: new Date().toISOString().slice(0, 10),
  provinces: provinces.map((p) => ({ ...p, climate: climate[p.id] })),
}));
console.log("done");
