// Turns the raw TÜİK MEDAS exports in scripts/raw/ into public/data/agri.json.
// Run: node scripts/build-agri-data.mjs
//  - tuik-bitkisel-uretim-il-2023-2024.txt : production (ton) per crop per province, mean of 2023 and 2024
//  - tuik-denge-ithalat-yeterlilik-2023-2024.txt : national import (ton) and self-sufficiency (%) per crop
import fs from "node:fs";

const raw = "scripts/raw";
const prodTxt = fs.readFileSync(`${raw}/tuik-bitkisel-uretim-il-2023-2024.txt`, "utf8").split(/\r?\n/);
const balTxt = fs.readFileSync(`${raw}/tuik-denge-ithalat-yeterlilik-2023-2024.txt`, "utf8").split(/\r?\n/);

const norm = (s) => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").trim();
const cols = prodTxt.find((l) => l.startsWith("#cols=")).slice(6).split(";").map((c) => c.replace(/-\d+$/, ""));

// Province names as used by the map (geoBoundaries), matched by accent-insensitive name.
const mapNames = JSON.parse(fs.readFileSync("public/data/provinces.json", "utf8")).provinces.map((p) => p.name);
const byNorm = Object.fromEntries(mapNames.map((n) => [norm(n), n]));
const colName = cols.map((c) => byNorm[norm(c)]);
const missing = cols.filter((c, i) => !colName[i]);
if (missing.length) throw new Error("unmatched provinces: " + missing.join(", "));

// Shorter display names for TÜİK's statistical product names.
const NICE = {
  "Buğday, Durum Buğdayı Hariç": "Buğday (ekmeklik)", "Durum Buğdayı": "Buğday (makarnalık)", "Arpa (Diğer)": "Arpa",
  "Şam Fıstığı (Antep Fıstığı)": "Antep fıstığı", "Çay Yaprakları": "Çay (yaş yaprak)", "Pamuk, Çırçırlanmamış (Kütlü)": "Pamuk (kütlü)",
  "Patates (Tatlı Patates Hariç)": "Patates", "Muz, Plantain Ve Benzerleri": "Muz", "Mısır": "Mısır (dane)",
  "Yağlık Zeytinler (Zeytinyağı Üretimi İçin)": "Zeytin (yağlık)", "Sofralık Zeytinler": "Zeytin (sofralık)",
  "Kanola Veya Kolza Tohumu": "Kanola", "Ayçiçeği Tohumu (Yağlık)": "Ayçiçeği (yağlık)", "Ayçiçeği Tohumu (Çerezlik)": "Ayçiçeği (çerezlik)",
  "Mercimek, Kuru (Kırmızı)": "Kırmızı mercimek", "Mercimek, Kuru (Yeşil)": "Yeşil mercimek", "Nohut, Kuru": "Nohut", "Fasulye, Kuru": "Kuru fasulye",
  "Tütün, İşlenmemiş": "Tütün", "Biber, Kuru, İşlenmemiş": "Kuru biber", "Limon Ve Misket Limonu": "Limon",
};
const crops = {}; // code -> { name, total }
const provinces = Object.fromEntries(mapNames.map((n) => [n, {}])); // name -> { code: ton }
for (const line of prodTxt) {
  if (!line || line.startsWith("#")) continue;
  const [key, vals] = line.split("=");
  const [code, name] = key.split("~");
  let total = 0;
  for (const pair of (vals ?? "").split(",").filter(Boolean)) {
    const [i, v] = pair.split(":").map(Number);
    if (!v) continue;
    provinces[colName[i]][code] = v;
    total += v;
  }
  crops[code] = { name: NICE[name] ?? name, total };
}

const balance = {}; // balance code -> { name, self: {2023,2024}, imp: {2023,2024} }
for (const line of balTxt) {
  if (!line || line.startsWith("#")) continue;
  const m = line.match(/^(.*?)\|([\d.]+)\s*\((.*)\)\|(\d{4})=(.*)$/);
  if (!m) continue;
  const [, meas, code, name, year, value] = m;
  const v = Number(value.replace(/,/g, ""));
  if (Number.isNaN(v)) continue;
  const b = (balance[code] ??= { name, self: {}, imp: {} });
  if (meas.startsWith("Yeterlilik")) b.self[year] = v;
  else if (meas.startsWith("İthalat")) b.imp[year] = v;
}

const out = {
  source: {
    production: "TÜİK MEDAS, Bitkisel Üretim İstatistikleri, il düzeyi (İBBS3), üretim miktarı (ton), 2023 ve 2024 ortalaması",
    balance: "TÜİK MEDAS, Bitkisel Ürün Denge Tabloları, Türkiye, yeterlilik derecesi (%) ve ithalat (ton), 2023-2024",
    retrieved: "2026-12-12",
  },
  crops,
  balance,
  provinces,
};
fs.writeFileSync("public/data/agri.json", JSON.stringify(out));

// Self-check: well-known specialities must come out on top.
const top = (p, n = 3) => Object.entries(provinces[p]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([c, v]) => `${crops[c].name} ${v}`);
const share = (p, code) => ((provinces[p][code] ?? 0) / crops[code].total) * 100;
console.assert(share("Ordu", "01.25.33.00.00.") > 25, "Ordu should dominate hazelnut");
console.assert(share("Rize", "01.27.12.00.00.") > 50, "Rize should dominate tea");
console.assert(share("Gaziantep", "01.25.34.00.00.") > 10 || share("Şanlıurfa", "01.25.34.00.00.") > 10, "SE should dominate pistachio");
console.log("crops", Object.keys(crops).length, "balance", Object.keys(balance).length);
console.log("Giresun", top("Giresun"), "| Rize", top("Rize"), "| Konya", top("Konya"));
console.log("bytes", fs.statSync("public/data/agri.json").size);
