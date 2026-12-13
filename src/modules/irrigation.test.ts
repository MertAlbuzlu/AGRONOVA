// irrigationAnalysisService, its Groq context, and the Türkiye-wide water / 2050 overview.
import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgriData } from "../engine/planting";
import type { ClimateSummary } from "../engine/engine";
import type { Province } from "../services/live";
import { buildProvinceProfile } from "../domain/profile";

const groq = vi.hoisted(() => ({ reply: null as null | (() => Promise<string>), calls: [] as unknown[][] }));
vi.mock("../ai/bridge", () => ({ generate: (...a: unknown[]) => { groq.calls.push(a); return groq.reply!(); }, lastCallInfo: () => ({ model: "openai/gpt-oss-120b", ms: 1800, promptTokens: 3200, completionTokens: 300, cached: false }) }));

import { analyzeIrrigation, differenceFrom, irrigationContext } from "./irrigationAnalysisService";
import { analyzeDrought, nationalOverview } from "./waterDroughtService";
import { askAdvisor, ruleBasedAnswer } from "./aiAdvisorService";
import { deriveDashboard } from "./dashboard";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const provinces = read("provinces.json").provinces as (Province & { climate: { now: ClimateSummary; y2050: ClimateSummary } })[];
const prov = (n: string) => provinces.find((p) => p.name === n)!;
const run = (il: string, crop: string, soil = null as null | Parameters<typeof analyzeIrrigation>[0]["soil"]) => {
  const pr = buildProvinceProfile(agri, il, prov(il).climate);
  return analyzeIrrigation({ province: il, crop: pr.productSuitabilityMap[crop], drought: analyzeDrought(prov(il).climate.now), soil })!;
};
const m = (a: ReturnType<typeof run>, k: string) => a.methods.find((x) => x.method === k)!;

beforeEach(() => { groq.reply = null; groq.calls = []; });

describe("irrigationAnalysisService", () => {
  it("same crop, different provinces: the regional rain changes the irrigation need and water use", () => {
    const van = run("Van", "misir"), sanliurfa = run("Şanlıurfa", "misir"), rize = run("Rize", "misir");
    expect(van.effectiveRainMm).not.toBe(rize.effectiveRainMm);
    expect(sanliurfa.netIrrigationMm).toBeGreaterThan(rize.netIrrigationMm);
    expect(m(sanliurfa, "damla").waterM3Da).not.toBe(m(rize, "damla").waterM3Da);
  });
  it("different crops: suitable methods and the recommendation change", () => {
    const wheat = run("Van", "bugday"), tomato = run("Van", "domates"), hazelnut = run("Giresun", "findik");
    expect(m(wheat, "damla").suitable).toBe(false); // close-sown cereal
    expect(m(tomato, "damla").suitable).toBe(true);
    expect(m(wheat, "miniYagmurlama").suitable).toBe(false);
    expect(m(hazelnut, "miniYagmurlama").suitable).toBe(true);
    expect(wheat.recommended).toBe("yagmurlama");
    expect(["damla", "yeraltiDamla"]).toContain(tomato.recommended);
    expect(run("Edirne", "celtik").methods.filter((x) => x.suitable).map((x) => x.method)).toEqual(["salma"]);
  });
  it("water use and savings are consistent: water = net need / efficiency, saving vs salma", () => {
    const a = run("Konya", "sekerpancari");
    expect(a.netIrrigationMm).toBe(Math.max(0, a.needMm - a.effectiveRainMm));
    for (const x of a.methods) {
      expect(x.waterM3Da).toBe(Math.round(a.netIrrigationMm / (x.efficiencyPct / 100)));
      expect(x.waterM3Da).toBeGreaterThanOrEqual(a.netIrrigationMm);
    }
    const salma = m(a, "salma"), drip = m(a, "damla");
    expect(salma.savingPct).toBe(0);
    expect(drip.savingPct).toBe(Math.round((1 - drip.waterM3Da / salma.waterM3Da) * 100)); // ≈ 44 %
    expect(a.leastWater).toBe("yeraltiDamla");
    expect(a.bestYield).toEqual(["damla", "yeraltiDamla"]); // equal uniformity → tie, both named
    // more uniform methods give equal or higher estimated yield than salma, never above the full-irrigation yield
    expect(drip.yieldKgDa!).toBeGreaterThanOrEqual(salma.yieldKgDa!);
    expect(salma.yieldKgDa!).toBeGreaterThanOrEqual(a.rainfedYieldKgDa!);
    expect(differenceFrom(a, "salma", "damla").waterM3Da).toBe(drip.waterM3Da - salma.waterM3Da);
  });
  it("sandy soil lowers salma efficiency", () => {
    const sandy = run("Konya", "sekerpancari", { texture: "kumlu", clay: 8, sand: 75, soc: 5, source: "ISRIC SoilGrids (canlı)" });
    expect(m(sandy, "salma").efficiencyPct).toBe(40);
  });
  it("no yield model for the crop: no kg/da is produced, the reason and missing data are given", () => {
    const a = run("Antalya", "biber"); // pepper has no FAO-33 yield coefficient in the engine
    expect(a.yieldAvailable).toBe(false);
    expect(a.methods.every((x) => x.yieldKgDa === null)).toBe(true);
    expect(a.rainfedYieldKgDa).toBeNull();
    expect(a.confidence).toBe("Düşük");
    expect(a.missing[0]).toMatch(/verim tepki katsayısı/);
    expect(irrigationContext(a).yontemler.every((y) => y.tahminiVerim_kg_da === null)).toBe(true);
  });
  it("rain covers the need: no false differences between methods", () => {
    const a = run("Rize", "cay");
    if (a.netIrrigationMm === 0) {
      expect(a.recommended).toBeNull();
      expect(a.bestYield).toEqual([]);
      expect(a.methods.every((x) => x.waterM3Da === 0)).toBe(true);
    }
  });
  it("real data and estimates are listed apart", () => {
    const a = run("Van", "bugday");
    expect(a.realData.join(" ")).toMatch(/NASA POWER/);
    expect(a.estimates.join(" ")).toMatch(/FAO/);
    expect(a.caveat).toMatch(/gübreleme, çeşit/);
  });
});

describe("Groq uses the service numbers", () => {
  const ctx = () => deriveDashboard({ agri, province: prov("Konya"), productKey: "sekerpancari", compareKeys: [], scenario: { dT: 0, dP: 0 }, days: null, hours: null, operation: "ilaclama", weather: null, today: new Date(2026, 11, 13) });
  it("the advisor context carries the irrigation analysis computed by the service", () => {
    const d = ctx();
    const sent = d.advisor.irrigationAnalysis!;
    expect(sent.urun).toBe("Şeker pancarı");
    const drip = sent.yontemler.find((y) => y.yontem === "Damla sulama")!;
    expect(drip.suTuketimi_m3_da).toBe(d.irrigation!.methods.find((x) => x.method === "damla")!.waterM3Da);
    expect(sent.onerilen).toBeTruthy();
  });
  it("the request to Groq contains those numbers and the rule not to invent yields", async () => {
    groq.reply = async () => "Damla sulama öne çıkıyor.\nGÜVEN: orta";
    const d = ctx();
    const r = await askAdvisor("key", d.advisor, [{ role: "user", content: "Hangi sulama yöntemi?" }]);
    expect(r.source).toBe("ai");
    const system = (groq.calls[0][1] as { system: string }).system;
    const drip = d.irrigation!.methods.find((x) => x.method === "damla")!;
    expect(system).toContain(`"suTuketimi_m3_da":${drip.waterM3Da}`);
    expect(system).toContain(`"tahminiVerim_kg_da":${drip.yieldKgDa}`);
    expect(system).toMatch(/hasat miktarı \(kg\/dekar\) veya su tasarrufu uydurma/);
  });
  it("without Groq the rule-based answer quotes the same numbers", () => {
    const d = ctx();
    const text = ruleBasedAnswer("Damla sulama mı salma mı?", d.advisor);
    expect(text).toContain(`${d.irrigation!.methods.find((x) => x.method === "damla")!.waterM3Da} m³/da`);
  });
});

describe("Türkiye-wide overview", () => {
  it("covers all provinces with drought levels and 2050 rankings", () => {
    const o = nationalOverview(provinces);
    expect(o.provinces).toBe(81);
    expect(Object.values(o.counts).reduce((a, b) => a + b, 0)).toBe(81);
    expect(o.driest).toHaveLength(5);
    expect(o.driest[0].aridity).toBeLessThanOrEqual(o.driest[4].aridity);
    expect(o.hotRise[0].hotDaysChange).toBeGreaterThanOrEqual(o.hotRise[4].hotDaysChange);
  });
});

describe("one savings story", () => {
  it("the KPI strip shows the irrigation card's own numbers (same method, same m³/da)", () => {
    const d = deriveDashboard({ agri, province: prov("Konya"), productKey: "sekerpancari", compareKeys: [], scenario: { dT: 0, dP: 0 }, days: null, hours: null, operation: "ilaclama", weather: null, today: new Date(2026, 11, 13) });
    const rec = d.irrigation!.methods.find((m) => m.method === d.irrigation!.recommended)!, salma = d.irrigation!.methods.find((m) => m.method === "salma")!;
    expect(d.kpis!.irrigation.value).toBe(salma.waterM3Da - rec.waterM3Da);
    expect(d.kpis!.irrigation.display).toMatch(/m³\/da$/);
    expect(d.kpis!.irrigation.note).toContain(`%${rec.savingPct}`);
  });
  it("an AI answer carries its call info (model, latency, tokens) for the transparency badge", async () => {
    groq.reply = async () => "Cevap\nGÜVEN: orta";
    const d = deriveDashboard({ agri, province: prov("Van"), productKey: "bugday", compareKeys: [], scenario: { dT: 0, dP: 0 }, days: null, hours: null, operation: "ilaclama", weather: null, today: new Date(2026, 11, 13) });
    const r = await askAdvisor("key", d.advisor, [{ role: "user", content: "Sulama?" }]);
    expect(r.call).toMatchObject({ model: "openai/gpt-oss-120b", promptTokens: 3200 });
    expect(r.contextFields).toBeGreaterThan(3);
  });
});

describe("context size", () => {
  it("the irrigation table is sent only for irrigation questions", async () => {
    groq.reply = async () => "ok\nGÜVEN: orta";
    const d = deriveDashboard({ agri, province: prov("Konya"), productKey: "sekerpancari", compareKeys: [], scenario: { dT: 0, dP: 0 }, days: null, hours: null, operation: "ilaclama", weather: null, today: new Date(2026, 11, 13) });
    await askAdvisor("key", d.advisor, [{ role: "user", content: "Bu hafta don riski var mı?" }]);
    await askAdvisor("key", d.advisor, [{ role: "user", content: "Damla mı salma mı?" }]);
    const sys = groq.calls.map((c) => (c[1] as { system: string }).system);
    expect(sys[0]).not.toContain("suTuketimi_m3_da");
    expect(sys[1]).toContain("suTuketimi_m3_da");
  });
});
