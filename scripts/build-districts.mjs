// Builds public/data/districts.geojson: Türkiye's districts (ilçe) with their province.
// Run: node scripts/build-districts.mjs <path-to-geoBoundaries-TUR-ADM2_simplified.geojson>
// Source: geoBoundaries TUR ADM2 (OpenStreetMap, ODbL). The province of each district is found by testing
// its centre point against public/data/provinces.geojson (point in polygon), nearest province as fallback.
import fs from "node:fs";

const src = process.argv[2];
if (!src) throw new Error("ADM2 geojson path required");
const adm2 = JSON.parse(fs.readFileSync(src, "utf8"));
const prov = JSON.parse(fs.readFileSync("public/data/provinces.geojson", "utf8"));
const meta = JSON.parse(fs.readFileSync("public/data/provinces.json", "utf8")).provinces;

const r = (n) => Math.round(n * 1000) / 1000; // ~100 m: enough for a district map, a third of the file size
const roundCoords = (c) => (typeof c[0] === "number" ? [r(c[0]), r(c[1])] : c.map(roundCoords));
const polys = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

// Area-weighted centroid of the largest ring, [lon, lat].
function centroid(g) {
  let best = null, bestA = 0;
  for (const p of polys(g)) {
    const ring = p[0];
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[i + 1], f = x1 * y2 - x2 * y1;
      a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
    }
    if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = [cx / (3 * a), cy / (3 * a)]; }
  }
  return best;
}
const inRing = ([x, y], ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inGeom = (pt, g) => polys(g).some((p) => inRing(pt, p[0]) && !p.slice(1).some((h) => inRing(pt, h)));
// A point inside the district: the centroid, or for odd shapes the middle of its first edge pair.
const insidePoint = (g) => {
  const c = centroid(g);
  if (inGeom(c, g)) return c;
  const ring = polys(g)[0][0];
  return [(ring[0][0] + ring[Math.floor(ring.length / 2)][0]) / 2, (ring[0][1] + ring[Math.floor(ring.length / 2)][1]) / 2];
};

let fallback = 0;
const features = adm2.features.map((f, i) => {
  const pt = insidePoint(f.geometry);
  let p = prov.features.find((pf) => inGeom(pt, pf.geometry));
  if (!p) { // coastline / border slivers: nearest province capital
    fallback++;
    const near = meta.reduce((a, b) => (Math.hypot(b.lon - pt[0], b.lat - pt[1]) < Math.hypot(a.lon - pt[0], a.lat - pt[1]) ? b : a));
    p = prov.features.find((pf) => pf.properties.id === near.id);
  }
  return {
    type: "Feature",
    properties: { id: i, name: f.properties.shapeName, pid: p.properties.id, province: p.properties.name, lat: r(pt[1]), lon: r(pt[0]) },
    geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) },
  };
});
fs.writeFileSync("public/data/districts.geojson", JSON.stringify({
  type: "FeatureCollection",
  source: "geoBoundaries TUR ADM2 (OpenStreetMap, ODbL 1.0)",
  features,
}));
const per = {};
features.forEach((f) => (per[f.properties.province] = (per[f.properties.province] ?? 0) + 1));
console.log("districts", features.length, "provinces covered", Object.keys(per).length, "nearest-province fallback", fallback);
console.log("size", Math.round(fs.statSync("public/data/districts.geojson").size / 1024), "KB");
console.log(Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, 5), Object.entries(per).sort((a, b) => a[1] - b[1]).slice(0, 5));
