// 10-year history (provinces from NASA POWER, districts from daily data), the district file, and district-driven dashboards.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import type { AgriData } from "../engine/planting";
import type { Province } from "../services/live";
import { climateFromDaily, history, summarize, type Day } from "../domain/climateStats";
import { analyzeHistory, historyContext, type ClimateHistory } from "./historyService";
import { deriveDashboard } from "./dashboard";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const data = read("provinces.json");
const provinces = data.provinces as (Province & { history: ClimateHistory })[];
const prov = (n: string) => provinces.find((p) => p.name === n)!;
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const districts = read("districts.geojson").features as { properties: { id: number; name: string; pid: number; province: string; lat: number; lon: number } }[];

// Synthetic 10 years: 20/10 °C every day, 1 mm/day; January frost every day (tn -2), July 36 °C heat.
const synth = (): Day[] => {
  const out: Day[] = [];
  for (let y = 2016; y <= 2025; y++) for (let d = new Date(Date.UTC(y, 0, 1)); d.getUTCFullYear() === y; d.setUTCDate(d.getUTCDate() + 1)) {
    const m = d.getUTCMonth();
    out.push({ year: y, month: m, doy: Math.floor((d.getTime() - Date.UTC(y, 0, 0)) / 864e5), tx: m === 6 ? 36 : 20 + (y - 2016) * 0.1, tn: m === 0 ? -2 : 10, p: 1 });
  }
  return out;
};

describe("province history data (NASA POWER 2016–2025)", () => {
  it("every province has 10 years, 12 months and a trend; the source says 2016-2025", () => {
    expect(data.source).toMatch(/NASA POWER 2016-2025/);
    expect(data.cmip6Deltas).toHaveLength(12);
    for (const p of provinces) {
      expect(p.history.years).toHaveLength(10);
      expect(p.history.months).toHaveLength(12);
      expect(p.history.period).toBe("2016-2025");
    }
    expect(prov("Erzurum").history.months[0].frostPct).toBeGreaterThan(90); // January frost nearly every day
    expect(prov("Antalya").history.months[0].frostPct).toBeLessThan(prov("Erzurum").history.months[0].frostPct);
  });
});

describe("climateStats (same method as the data script)", () => {
  it("summary and history from daily data", () => {
    const days = synth();
    const s = summarize(days, 39, 10);
    expect(s.annualPrecip).toBe(365); // 1 mm/day (leap days averaged)
    expect(s.frostDays).toBe(31);
    expect(s.hotDays).toBe(31);
    const h = history(days);
    expect(h.years).toHaveLength(10);
    expect(h.months[0].frostPct).toBe(100);
    expect(h.months[6].hotPct).toBe(100);
    expect(h.months[3].wetPct).toBe(100);
    expect(h.trend.tempPerDecade).toBeGreaterThan(0); // tx rises 0.1 °C a year
  });
  it("2050 uses the CMIP6 monthly deltas", () => {
    const days = synth(), d = data.cmip6Deltas;
    const c = climateFromDaily(days, 39, d);
    expect(c.climate.y2050.meanTemp).toBeGreaterThan(c.climate.now.meanTemp);
    expect(c.history.years).toHaveLength(10);
  });
});

describe("analyzeHistory: today against the last 10 years", () => {
  const h = prov("Konya").history;
  it("a warmer, drier 16-day forecast is reported as such", () => {
    const m = h.months[11];
    const days = Array.from({ length: 16 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, "0")}`, tmax: m.tx + 3, tmin: m.tn + 3, precip: 0, et0: 1 }));
    const x = analyzeHistory(h, days, new Date(2026, 11, 1));
    expect(x.forecast!.dT).toBeCloseTo(3, 0);
    expect(x.forecast!.pForecast).toBe(0);
    expect(x.month.name).toBe("Aralık");
    expect(x.sentences[0]).toMatch(/3 °C daha sıcak/);
    expect(x.sentences.join(" ")).not.toMatch(/%\d+'/); // no hand-made number suffixes
  });
  it("works without a forecast and gives the AI measured frequencies", () => {
    const x = analyzeHistory(h, null, new Date(2026, 0, 10));
    expect(x.forecast).toBeNull();
    const c = historyContext(x);
    expect(c.buAy.donGunuOrani_yuzde).toBe(h.months[0].frostPct);
    expect(c.not).toMatch(/gelecek garantisi değildir/);
  });
});

describe("districts", () => {
  it("973 districts, every one inside a real province, names as expected", () => {
    expect(districts).toHaveLength(973);
    const ids = new Set(provinces.map((p) => p.id));
    for (const d of districts) { expect(ids.has(d.properties.pid)).toBe(true); expect(d.properties.province).toBe(provinces[d.properties.pid].name); }
    expect(new Set(districts.map((d) => d.properties.pid)).size).toBe(81);
    const adana = districts.filter((d) => d.properties.province === "Adana").map((d) => d.properties.name);
    expect(adana).toEqual(expect.arrayContaining(["Seyhan", "Çukurova", "Ceyhan", "Kozan", "Yüreğir"]));
  });
  it("every district ships with its 10-year climate (same source as provinces); coastal ET₀ is repaired", () => {
    const dc = read("district-climate.json");
    expect(dc.source).toMatch(/NASA POWER 2016-2025/);
    expect(Object.keys(dc.districts)).toHaveLength(973);
    const of = (il: string, n: string) => dc.districts[districts.find((d) => d.properties.province === il && d.properties.name === n)!.properties.id];
    expect(of("Adana", "Pozantı").climate.now.meanTemp).toBeLessThan(of("Adana", "Seyhan").climate.now.meanTemp - 4); // 1 200 m higher
    expect(of("Adana", "Karataş").et0FromProvince).toBe(true);
    for (const c of Object.values(dc.districts) as { climate: { now: { annualEt0: number } }; history: ClimateHistory }[]) {
      expect(c.history.years).toHaveLength(10);
      expect(c.climate.now.annualEt0).toBeGreaterThan(400);
    }
  });
  it("a district's climate drives the dashboard and the AI context names the district", () => {
    const adana = prov("Adana");
    const cooler = { ...adana.climate!.now, meanTemp: adana.climate!.now.meanTemp - 6, annualPrecip: adana.climate!.now.annualPrecip + 400 };
    const district = { ...adana, id: 1000 + 5, climate: { now: cooler, y2050: adana.climate!.y2050 } };
    const base = { agri, productKey: "narenciye", compareKeys: [], scenario: { dT: 0, dP: 0 }, days: null, hours: null, operation: "ilaclama" as const, weather: null, today: new Date(2026, 11, 13) };
    const il = deriveDashboard({ ...base, province: adana });
    const ilce = deriveDashboard({ ...base, province: district, district: "Kozan" });
    expect(ilce.advisor.selectedProvince).toMatchObject({ il: "Adana", ilce: "Kozan" });
    expect(ilce.advisor.selectedProvince!.iklimKaynagi).toMatch(/Kozan ilçe merkezi/);
    expect(ilce.drought!.annualPrecip).toBe(cooler.annualPrecip);
    expect(ilce.drought!.annualPrecip).not.toBe(il.drought!.annualPrecip);
  });
});

describe("growing plan with a district", () => {
  it("names the district, adds the planting-month frost history and warns about frost", async () => {
    const { planFacts, rulePlan } = await import("../ai/assistant");
    const { buildProvinceProfile } = await import("../domain/profile");
    const van = prov("Van");
    const profile = buildProvinceProfile(agri, "Van", van.climate!);
    const p = profile.productSuitabilityMap["bugday"];
    const f = planFacts(agri, profile, p, { ilce: "Erciş", history: van.history });
    expect(f.yer).toBe("Van › Erciş");
    expect(f.iklimKaynagi).toMatch(/Erciş ilçe merkezi/);
    expect(f.gecmis10Yil!.ekimAylari.map((m) => m.ay)).toEqual(p.calendar.plantingMonths.map((m) => ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"][m - 1]));
    const plan = rulePlan(f);
    expect(plan.il).toBe("Van › Erciş");
    expect(plan.ozet).toMatch(/^Van › Erciş için Buğday/);
    if (f.gecmis10Yil!.ekimAylari.some((m) => m.donGunuOrani_yuzde >= 20)) expect(plan.dikkat.join(" ")).toMatch(/don görülen gün oranı/);
    // irrigation method from the irrigation analysis: wheat is close-sown, so no drip
    expect(f.sulama?.uygunOlmayanlar.join(" ")).toMatch(/Damla sulama/);
    if (f.sulama) expect(plan.adimlar.find((s) => s.asama === "Sulama")!.yapilacaklar.join(" ")).not.toMatch(/damla/i);
    // without a district the plan stays province-level
    expect(rulePlan(planFacts(agri, profile, p)).il).toBe("Van");
  });
});
