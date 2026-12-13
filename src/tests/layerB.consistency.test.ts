// LAYER B — data consistency: not "does it run" but "is what it produces sensible and coherent", over all 81 provinces.
import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgriData } from "../engine/planting";
import type { ClimateSummary, DayWeather } from "../engine/engine";
import type { Province } from "../services/live";

const groq = vi.hoisted(() => ({ calls: [] as unknown[][], reply: async () => "Cevap.\nGÜVEN: orta" }));
vi.mock("../ai/bridge", () => ({ generate: (...a: unknown[]) => { groq.calls.push(a); return groq.reply(); }, lastCallInfo: () => null }));

import { buildProvinceProfile } from "../domain/profile";
import { seasonalRainShare } from "../domain/water";
import { monthName, timeline } from "../domain/calendar";
import { RULES } from "../config/agriRules";
import { deriveDashboard, type DashboardInput } from "../modules/dashboard";
import { analyzeDrought } from "../modules/waterDroughtService";
import { defaultCompareKeys, scoreCrop } from "../modules/cropComparisonService";
import { runScenario } from "../modules/climateScenarioService";
import { cropRisks, stageOf } from "../modules/agriRiskService";
import { askAdvisor, parseAdvisorReply } from "../modules/aiAdvisorService";
import { buildChatContext } from "../ai/context";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const provinces = read("provinces.json").provinces as (Province & { climate: { now: ClimateSummary; y2050: ClimateSummary } })[];
const prov = (n: string) => provinces.find((p) => p.name === n)!;
const profileOf = (n: string) => buildProvinceProfile(agri, n, prov(n).climate);
const DEC = new Date(2026, 11, 13, 8);
const input = (name: string, over: Partial<DashboardInput> = {}): DashboardInput => {
  const pr = profileOf(name);
  return { agri, province: prov(name), productKey: pr.top4Products[0], compareKeys: defaultCompareKeys(pr), scenario: { dT: 0, dP: 0 }, days: null, hours: null, operation: "ilaclama", weather: null, today: DEC, ...over };
};

/** Every number in a value is finite; every string free of NaN / undefined / [object Object]. Returns the offending paths. */
function badValues(v: unknown, path = "$", out: string[] = [], seen = new Set<unknown>()): string[] {
  if (typeof v === "number" && !Number.isFinite(v)) out.push(`${path}=${v}`);
  else if (typeof v === "string" && /\bNaN\b|\bundefined\b|\[object Object\]|\bInfinity\b/.test(v)) out.push(`${path}="${v.slice(0, 80)}"`);
  else if (v && typeof v === "object" && !seen.has(v)) {
    seen.add(v);
    for (const [k, x] of Object.entries(v)) badValues(x, `${path}.${k}`, out, seen);
  }
  return out;
}

describe("B1 numeric validity — all 81 provinces, today and an extreme scenario", () => {
  it("no NaN / Infinity / undefined / [object Object] anywhere in the dashboard", () => {
    const bad: string[] = [];
    for (const p of provinces) for (const scenario of [{ dT: 0, dP: 0 }, { dT: 4, dP: -40 }]) {
      bad.push(...badValues(deriveDashboard(input(p.name, { scenario })), p.name).slice(0, 3));
    }
    expect(bad).toEqual([]);
  });
  it("scores and percentages within 0–100, water amounts >= 0", () => {
    const bad: string[] = [];
    for (const p of provinces) {
      const d = deriveDashboard(input(p.name));
      const pct = (label: string, v: number | null | undefined) => { if (v != null && (v < 0 || v > 100)) bad.push(`${p.name} ${label}=${v}`); };
      pct("drought.score", d.drought?.score);
      d.comparison?.crops.forEach((c) => { pct(`${c.key}.overall`, c.overall); Object.entries(c.dims).forEach(([k, x]) => pct(`${c.key}.${k}`, x.score)); });
      d.irrigation?.methods.forEach((m) => { pct(`${m.method}.efficiency`, m.efficiencyPct); pct(`${m.method}.saving`, m.savingPct); if (m.waterM3Da < 0) bad.push(`${p.name} ${m.method} water<0`); });
      if (d.kpis?.waterSaving.value != null) pct("kpi.waterSaving", d.kpis.waterSaving.value);
      for (const s of Object.values(d.scenarioResult!.profile.productSuitabilityMap)) {
        if (s.waterBalance.effectiveRain < 0 || s.waterBalance.requirement <= 0 || s.waterBalance.irrigationM3PerHa < 0) bad.push(`${p.name} ${s.crop.key} water balance`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("B2 geography and agronomy — humid Giresun vs dry/continental Van and Konya", () => {
  const g = deriveDashboard(input("Giresun")), v = deriveDashboard(input("Van")), k = deriveDashboard(input("Konya"));
  it("different places give different rankings and scores", () => {
    expect(profileOf("Giresun").top4Products).not.toEqual(profileOf("Konya").top4Products);
    const order = (n: string) => Object.values(runScenario(agri, n, prov(n).climate, { dT: 0, dP: 0 }, DEC).baseScores).sort((a, b) => b.overall - a.overall).slice(0, 5).map((s) => s.key);
    expect(order("Giresun")).not.toEqual(order("Van"));
  });
  it("the humid province has more rain, a better water balance and lower drought risk", () => {
    expect(g.drought!.annualPrecip).toBeGreaterThan(k.drought!.annualPrecip);
    expect(g.drought!.waterBalance).toBeGreaterThan(k.drought!.waterBalance);
    expect(g.drought!.waterBalance).toBeGreaterThan(v.drought!.waterBalance);
    expect(g.drought!.score).toBeLessThan(k.drought!.score);
    expect(g.drought!.score).toBeLessThan(v.drought!.score);
  });
  it("the same crop needs more irrigation in the dry province", () => {
    const need = (n: string) => profileOf(n).productSuitabilityMap["misir"].waterBalance;
    expect(need("Konya").effectiveRain).toBeLessThan(need("Giresun").effectiveRain);
    expect(need("Konya").irrigationM3PerHa).toBeGreaterThan(need("Giresun").irrigationM3PerHa);
  });
  it("lower-need crops never score worse on water than higher-need crops with the same rain season (every province)", () => {
    const bad: string[] = [];
    for (const p of provinces) {
      const pr = profileOf(p.name), d = analyzeDrought(p.climate.now);
      // the same season the profile used for the water balance (crops with no window here use the mild-climate window)
      const all = Object.values(pr.productSuitabilityMap).map((s) => ({ s, w: scoreCrop(s, p.climate.now, d, DEC).dims.water.score, share: seasonalRainShare(s.crop.method, s.calendar.plantingMonths.length ? s.calendar.plantingMonths : s.crop.windows["ılıman"]) }));
      for (const a of all) for (const b of all) {
        if (a.share === b.share && a.s.waterBalance.requirement < b.s.waterBalance.requirement && a.w < b.w) bad.push(`${p.name}: ${a.s.crop.name} ${a.s.waterBalance.requirement}mm→${a.w} < ${b.s.crop.name} ${b.s.waterBalance.requirement}mm→${b.w}`);
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });
});

describe("B3 what-if monotonicity — hotter and drier never makes things better", () => {
  const ORD = ["DUSUK", "ORTA", "YUKSEK", "KRITIK"];
  it("drought risk does not fall: base → +2 °C/−25 % → +3 °C/−30 % (all provinces)", () => {
    const bad: string[] = [];
    for (const p of provinces) {
      const r = [{ dT: 0, dP: 0 }, { dT: 2, dP: -25 }, { dT: 3, dP: -30 }].map((s) => runScenario(agri, p.name, p.climate, s, DEC).drought);
      for (let i = 1; i < r.length; i++) {
        if (r[i].score < r[i - 1].score) bad.push(`${p.name} score ${r[i - 1].score}→${r[i].score}`);
        if (ORD.indexOf(r[i].droughtRiskLevel) < ORD.indexOf(r[i - 1].droughtRiskLevel)) bad.push(`${p.name} level ${r[i - 1].droughtRiskLevel}→${r[i].droughtRiskLevel}`);
        if (r[i].waterBalance > r[i - 1].waterBalance) bad.push(`${p.name} balance rose`);
      }
    }
    expect(bad).toEqual([]);
  });
  it("effective rain never rises when annual rain falls (all provinces, all crops)", () => {
    const bad: string[] = [];
    for (const p of provinces) {
      const sr = runScenario(agri, p.name, p.climate, { dT: 3, dP: -30 }, DEC);
      for (const [key, s] of Object.entries(sr.profile.productSuitabilityMap)) {
        const b = sr.baseProfile.productSuitabilityMap[key].waterBalance.effectiveRain;
        if (s.waterBalance.effectiveRain > b) bad.push(`${p.name} ${s.crop.name} ${b}→${s.waterBalance.effectiveRain} mm`);
      }
    }
    expect(bad.length, bad.slice(0, 5).join("; ")).toBe(0);
  });
  it("thirsty crops (>= 700 mm) lose suitability under +3 °C/−30 % (all provinces)", () => {
    const bad: string[] = [];
    for (const p of provinces) {
      const sr = runScenario(agri, p.name, p.climate, { dT: 3, dP: -30 }, DEC);
      for (const [key, s] of Object.entries(sr.scores)) {
        if (sr.baseProfile.productSuitabilityMap[key].waterBalance.requirement >= 700 && s.overall > sr.baseScores[key].overall) bad.push(`${p.name} ${s.name} ${sr.baseScores[key].overall}→${s.overall}`);
        if (s.dims.water.score > sr.baseScores[key].dims.water.score) bad.push(`${p.name} ${s.name} water score rose`);
      }
    }
    const thirsty = bad.filter((b) => !b.endsWith("water score rose")).length, water = bad.length - thirsty;
    expect(bad.length, `${thirsty} thirsty-crop gains, ${water} water-score rises; e.g. ${bad.slice(0, 4).join("; ")}`).toBe(0);
  });
});

describe("B4 calendar and phenology", () => {
  it("every planting / harvest month is 1–12; the period text and the 12-cell timeline agree", () => {
    const bad: string[] = [];
    for (const p of ["Van", "Giresun", "Antalya", "Erzurum", "Konya"]) for (const s of Object.values(profileOf(p).productSuitabilityMap)) {
      const { plantingMonths: P, harvestMonths: H, plantingPeriod, harvestPeriod } = s.calendar;
      for (const m of [...P, ...H]) if (!Number.isInteger(m) || m < 1 || m > 12) bad.push(`${p} ${s.crop.key} month ${m}`);
      const cells = timeline({ plantingMonths: P, harvestMonths: H });
      expect(cells).toHaveLength(12);
      cells.forEach((c, i) => {
        if (P.includes(i + 1) !== c.plant) bad.push(`${p} ${s.crop.key} planting cell ${i + 1}`);
        if (H.includes(i + 1) !== c.harvest) bad.push(`${p} ${s.crop.key} harvest cell ${i + 1}`);
      });
      for (const m of P) if (!plantingPeriod.some((t) => t.includes(monthName(m)))) bad.push(`${p} ${s.crop.key} period text misses ${monthName(m)}`);
      for (const m of H) if (!harvestPeriod.some((t) => t.includes(monthName(m)))) bad.push(`${p} ${s.crop.key} harvest text misses ${monthName(m)}`);
    }
    expect(bad.slice(0, 6)).toEqual([]);
  });
  it("frost warning only below the threshold, heat warning only above it", () => {
    const pr = profileOf("Konya");
    // a crop and a month where the stage is frost- and heat-sensitive
    let pick: { p: (typeof pr.productSuitabilityMap)[string]; m: number } | null = null;
    for (const p of Object.values(pr.productSuitabilityMap)) for (let m = 1; m <= 12 && !pick; m++) if (stageOf(p, m) === "Çiçeklenme") pick = { p, m };
    expect(pick).not.toBeNull();
    const today = new Date(2026, pick!.m - 1, 1);
    const days = (o: Partial<DayWeather>) => Array.from({ length: 16 }, (_, i) => ({ date: `2026-${String(pick!.m).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`, tmax: 22, tmin: 8, precip: 0, et0: 1, ...o }));
    const types = (o: Partial<DayWeather>) => cropRisks(pick!.p, days(o), today).risks.map((r) => r.type);
    expect(types({ tmin: RULES.risk.frostWarnC + 0.5 })).not.toContain("DON");
    expect(types({ tmin: RULES.risk.frostWarnC - 1 })).toContain("DON");
    expect(types({ tmax: RULES.risk.heatWarnC - 0.5 })).not.toContain("ASIRI_SICAKLIK");
    expect(types({ tmax: RULES.risk.heatStressC + 1 })).toContain("ASIRI_SICAKLIK");
  });
});

describe("B5 cross-panel sync — switching Giresun → Van updates everything together", () => {
  it("dashboard, comparison, risks, KPIs, irrigation, history and AI context all describe Van", () => {
    const vanProfile = profileOf("Van");
    const days = Array.from({ length: 16 }, (_, i) => ({ date: `2026-12-${String(13 + i > 31 ? 31 : 13 + i).padStart(2, "0")}`, tmax: 1, tmin: -12, precip: 0.5, et0: 0.8 }));
    const weather = { temp: -4.2, feels: -9.1, humidity: 71, wind: 14, precip: 0, code: 3 };
    deriveDashboard(input("Giresun"));
    const d = deriveDashboard(input("Van", { days, weather }));
    const product = vanProfile.productSuitabilityMap[vanProfile.top4Products[0]].crop.name;
    expect(d.advisor.selectedProvince?.il).toBe("Van");
    expect(d.advisor.liveWeather?.sicaklik_C).toBe(-4.2);
    expect(d.drought!.annualPrecip).toBe(prov("Van").climate.now.annualPrecip);
    for (const c of d.comparison!.crops) expect(Object.keys(vanProfile.productSuitabilityMap)).toContain(c.key);
    expect(d.risks!.risks.every((r) => r.crop === product)).toBe(true);
    expect(d.kpis!.resilience.note).toBe(product);
    expect(d.irrigation!.province).toBe("Van");
    expect(d.irrigation!.crop).toBe(product);
    expect(d.history?.period).toBe("2016-2025");
    const chat = buildChatContext({ layerLabel: "Su dengesi", province: prov("Van"), profile: vanProfile, weather, productKey: vanProfile.top4Products[0], today: DEC });
    expect(JSON.stringify(chat)).toContain("Van");
    expect(JSON.stringify(chat)).not.toContain("Giresun");
  });
});

describe("B6 AI context and parsing", () => {
  beforeEach(() => { groq.calls = []; });
  it("the request to Groq carries the active province, live weather and analysis results", async () => {
    const weather = { temp: 7.5, feels: 5, humidity: 66, wind: 9, precip: 0, code: 2 };
    const d = deriveDashboard(input("Konya", { weather }));
    await askAdvisor("key", d.advisor, [{ role: "user", content: "Bu ilde kuraklık riski nedir?" }]);
    const system = (groq.calls[0][1] as { system: string }).system;
    for (const needle of ["\"il\":\"Konya\"", "\"sicaklik_C\":7.5", "\"kuraklikRiski\"", "\"comparisonResult\"", "\"gecmis10Yil\""]) expect(system).toContain(needle);
  });
  it("evidence and confidence parsing: empty, missing and malformed confidence lines", async () => {
    groq.reply = async () => "GÜVEN: orta"; // the model wrote only the confidence line
    const d = deriveDashboard(input("Konya"));
    const r = await askAdvisor("key", d.advisor, [{ role: "user", content: "?" }]);
    expect(r.text.trim().length).toBeGreaterThan(0); // must not show an empty bubble
    expect(parseAdvisorReply("Metin\nGÜVEN: çok yüksek").confidence).toBeNull();
    expect(parseAdvisorReply("Metin\nGuven duzeyi: düşük").confidence).toBe("düşük");
    groq.reply = async () => "Cevap.\nGÜVEN: orta";
  });
});
