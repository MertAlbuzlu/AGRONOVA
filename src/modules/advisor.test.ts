// aiAdvisorService (with a mocked Groq bridge) and dashboard integration: one state change updates every module together.
import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgriData } from "../engine/planting";
import type { Province } from "../services/live";

// Plain stub (not vi.fn): Vitest reports errors thrown by spied functions even when the caller catches them.
const groq = vi.hoisted(() => ({ reply: null as null | (() => Promise<string>), calls: [] as unknown[][] }));
vi.mock("../ai/bridge", () => ({ generate: (...a: unknown[]) => { groq.calls.push(a); return groq.reply!(); }, lastCallInfo: () => ({ model: "openai/gpt-oss-120b", ms: 1800, promptTokens: 3200, completionTokens: 300, cached: false }) }));

import { askAdvisor, buildDecisionTrace, evidenceFrom, parseAdvisorReply, ruleBasedAnswer } from "./aiAdvisorService";
import { deriveDashboard, type DashboardInput } from "./dashboard";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const provinces = read("provinces.json").provinces as Province[];
const prov = (name: string) => provinces.find((p) => p.name === name)!;
const DEC = new Date(2026, 11, 13, 8);
const weather = { temp: -4.2, feels: -9.1, humidity: 71, wind: 14, precip: 0, code: 3 };
const days = Array.from({ length: 16 }, (_, i) => ({ date: `2026-12-${String(13 + i > 31 ? 31 : 13 + i).padStart(2, "0")}`, tmin: -12, tmax: 1, precip: 0.5, et0: 0.8 }));
const input = (over: Partial<DashboardInput> = {}): DashboardInput => ({
  agri, province: prov("Van"), productKey: "sekerpancari", compareKeys: ["arpa", "bugday", "sekerpancari"], scenario: { dT: 0, dP: 0 },
  days, hours: null, operation: "ilaclama", weather, today: DEC, ...over,
});

beforeEach(() => { groq.reply = null; groq.calls = []; });

describe("aiAdvisorService", () => {
  it("compiles the context JSON from the app state", () => {
    const ctx = deriveDashboard(input()).advisor;
    expect(Object.keys(ctx)).toEqual(expect.arrayContaining(["selectedProvince", "liveWeather", "topCrops", "comparisonResult", "waterDroughtAnalysis", "activeRisks", "activeScenario"]));
    expect(ctx.selectedProvince?.il).toBe("Van");
    expect(ctx.liveWeather).toMatchObject({ sicaklik_C: -4.2, hissedilen_C: -9.1, nem_yuzde: 71 });
    expect(ctx.comparisonResult?.kazanan).toBe("Arpa");
    // scores are named unambiguously and carry the real need, so "low score" is not read as "low water need"
    expect(ctx.comparisonResult?.urunler.find((u) => u.urun === "Şeker pancarı")).toMatchObject({ suIhtiyaci_mm_sezon: 650 });
    expect(ctx.comparisonResult?.skorAciklamasi).toMatch(/yüksek skor daha iyidir/);
    expect(ctx.waterDroughtAnalysis?.kuraklikRiski).toBe("Yüksek");
    expect(ctx.activeScenario).toBeNull(); // base scenario
    expect(ctx.topCrops.length).toBeGreaterThan(0);
    expect(ctx.eksikVeriler.join(" ")).toMatch(/saatlik tahmin/); // hours: null → said, not invented
  });
  it("parses the evidence/confidence trailer of a Groq answer", () => {
    expect(parseAdvisorReply("Arpa daha uygun.\n* Su ihtiyacı düşük\n\nGÜVEN: orta")).toEqual({ answer: "Arpa daha uygun.\n* Su ihtiyacı düşük", confidence: "orta" });
    expect(parseAdvisorReply("Cevap\n**GÜVEN: yüksek**").confidence).toBe("yüksek");
    expect(parseAdvisorReply("Güven satırı yok")).toEqual({ answer: "Güven satırı yok", confidence: null });
  });
  it("answers from Groq with the evidence block built from the context", async () => {
    groq.reply = async () => "Van'da arpa daha avantajlı.\nGÜVEN: yüksek";
    const ctx = deriveDashboard(input()).advisor;
    const r = await askAdvisor("desktop-bridge", ctx, [{ role: "user", content: "Bu ilde hangi iki ürün daha avantajlı?" }]);
    expect(r).toMatchObject({ source: "ai", confidence: "yüksek", text: "Van'da arpa daha avantajlı.", notice: null });
    expect(r.evidence.sources).toEqual(expect.arrayContaining(["Open-Meteo (canlı)", "TÜİK il üretimi"]));
    expect(r.evidence.weather[0]).toMatch(/-4,2|-4\.2/);
    const sent = groq.calls[0][1] as { system: string };
    expect(sent.system).toContain('"comparisonResult"');
    expect(sent.system).toContain("GÜVEN");
  });
  it("falls back to a rule-based answer when Groq fails (e.g. 429) and never throws", async () => {
    groq.reply = () => Promise.reject(new Error("Groq dakikalık istek limitine ulaşıldı. Lütfen 30 saniye sonra tekrar deneyin."));
    const ctx = deriveDashboard(input()).advisor;
    const r = await askAdvisor("desktop-bridge", ctx, [{ role: "user", content: "Su ihtiyacı daha düşük alternatifler neler?" }]);
    expect(r.source).toBe("kural");
    expect(r.notice).toMatch(/30 saniye.*kural tabanlı/);
    expect(r.text).toMatch(/kuraklık riski \*\*yüksek\*\*/);
    expect(r.text).toMatch(/Arpa/);
  });
  it("without an API key it answers from rules without calling Groq", async () => {
    const r = await askAdvisor("", deriveDashboard(input()).advisor, [{ role: "user", content: "Önerdiğin ürünü hangi verilere göre seçtin?" }]);
    expect(groq.calls).toHaveLength(0);
    expect(r.source).toBe("kural");
    expect(r.text).toMatch(/Kaynaklar:/);
  });
  it("rule answers cover the quick prompts and the no-province case", () => {
    const ctx = deriveDashboard(input()).advisor;
    expect(ruleBasedAnswer("Bu ilde hangi iki ürün daha avantajlı?", ctx)).toMatch(/öne çıkan iki ürün/);
    expect(ruleBasedAnswer("Önümüzdeki hafta ekim/ilaçlama için uygun mu?", ctx)).toMatch(/Saatlik tahmin olmadığı/);
    const empty = deriveDashboard(input({ province: null })).advisor;
    expect(ruleBasedAnswer("Ne ekeyim?", empty)).toMatch(/il seçin/);
    expect(evidenceFrom(empty).missing).toContain("il seçilmedi");
  });
  it("decision trace lists the real steps with values", () => {
    const d = deriveDashboard(input());
    const t = buildDecisionTrace({ province: "Van", weather, drought: d.drought, comparison: d.comparison, alternatives: d.alternatives, risks: d.risks, mode: "kural", decisions: 4 });
    expect(t).toHaveLength(6);
    expect(t[0]).toBe("Van ilinin anlık sıcaklık (-4.2 °C) ve nem (%71) verileri alındı (Open-Meteo).");
    const vc = prov("Van").climate!.now; // values follow the data file (NASA POWER 2016–2025)
    expect(t[1]).toContain(`${vc.annualPrecip} mm/yıl`);
    expect(t[1]).toMatch(/yüksek/);
    expect(t[4]).toMatch(/Arpa.*%38/);
    expect(t[5]).toMatch(/Kural tabanlı motor 4 karar/);
  });
});

describe("dashboard integration", () => {
  it("province change (Giresun → Van) updates KPIs, comparison, risks and AI context together", () => {
    const g = deriveDashboard(input({ province: prov("Giresun"), productKey: "findik", compareKeys: ["findik", "cay"] }));
    const v = deriveDashboard(input());
    expect(g.advisor.selectedProvince?.il).toBe("Giresun");
    expect(v.advisor.selectedProvince?.il).toBe("Van");
    expect(g.comparison!.crops.map((c) => c.key).sort()).toEqual(["cay", "findik"]);
    expect(v.comparison!.crops.map((c) => c.key).sort()).toEqual(["arpa", "bugday", "sekerpancari"]);
    expect(g.drought!.droughtRiskLevel).not.toBe(v.drought!.droughtRiskLevel);
    expect(v.kpis!.waterSaving.display).toBe("%38");
    expect(g.kpis!.waterSaving.note).not.toBe(v.kpis!.waterSaving.note);
    expect(v.advisor.comparisonResult?.kazanan).toBe(v.comparison!.crops.find((c) => c.key === v.comparison!.winner)?.name);
  });
  it("moving the scenario sliders recomputes drought, scores, KPIs and the AI scenario", () => {
    const base = deriveDashboard(input());
    const hot = deriveDashboard(input({ scenario: { dT: 2, dP: -25 } }));
    expect(hot.drought!.score).toBeGreaterThan(base.drought!.score);
    expect(hot.scenarioResult!.scores.sekerpancari.overall).toBeLessThan(base.scenarioResult!.scores.sekerpancari.overall);
    expect(hot.advisor.activeScenario).toMatchObject({ sicaklikDegisimi_C: 2, yagisDegisimi_yuzde: -25, senaryoIklimi: { yillikYagis_mm: Math.round(prov("Van").climate!.now.annualPrecip * 0.75) } });
    // real and simulated data stay apart in the AI context
    expect(hot.advisor.selectedProvince?.iklim?.yillikYagis_mm).toBe(prov("Van").climate!.now.annualPrecip);
    expect(hot.advisor.waterDroughtAnalysis?.yagis_mm).toBe(prov("Van").climate!.now.annualPrecip);
    expect(hot.advisor.topCrops).toEqual(base.advisor.topCrops);
    expect(hot.advisor.comparisonResult?.kapsam).toMatch(/senaryo/);
    expect(base.advisor.comparisonResult?.kapsam).toBe("bugünkü iklim");
    expect(hot.kpis!.irrigation.value!).toBeGreaterThan(base.kpis!.irrigation.value!); // more irrigation to save in a drier climate
    // weather risks stay tied to the real forecast, not the scenario
    expect(hot.risks!.stage).toBe(base.risks!.stage);
  });
  it("feature flags switch modules off independently", () => {
    const d = deriveDashboard(input({ features: { cropComparison: false, agriRisk: false } }));
    expect(d.comparison).toBeNull();
    expect(d.risks).toBeNull();
    expect(d.advisor.comparisonResult).toBeNull();
    expect(d.drought).not.toBeNull(); // others keep working
    const noScenario = deriveDashboard(input({ scenario: { dT: 3, dP: -20 }, features: { climateScenario: false } }));
    expect(noScenario.drought!.score).toBe(deriveDashboard(input()).drought!.score);
  });
  it("no province or no data: empty but valid dashboard", () => {
    const d = deriveDashboard(input({ province: null, days: null, weather: null }));
    expect(d).toMatchObject({ ready: false, comparison: null, kpis: null, risks: null });
    expect(d.advisor.selectedProvince).toBeNull();
  });
});
