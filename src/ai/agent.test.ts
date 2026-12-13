// The 16-day irrigation and fertiliser plan: method efficiency from the irrigation card, per-dekar units, guard caps.
import { describe, expect, it } from "vitest";
import { cropById } from "../data/crops";
import { DEFAULT_SOIL, planIrrigation, type DayWeather } from "../engine/engine";
import { RULES } from "../config/agriRules";
import { decideWithRules, guard, type AgentOutput, type Context } from "./agent";

const hotDry = (n: number, start = "2026-07-01"): DayWeather[] =>
  Array.from({ length: n }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return { date: d.toISOString().slice(0, 10), tmax: 34, tmin: 18, precip: 0, et0: 7 }; });

const ctx = (over: Partial<Context> = {}): Context => ({
  il: "Konya › Ereğli", tarih: "2026-07-01", urun: { ad: "Mısır", evre: "orta", gun: 70, kc: 1.2 }, anlik: null,
  toprak: { ...DEFAULT_SOIL, tawMm: 120, rawMm: 60 }, iklimUygunluk: { bugun: 80, y2050: 70, sinirlar: [], sinirlar2050: [] }, alternatifler: [],
  tahmin16: hotDry(16).map((d, i) => ({ tarih: d.date, tmax: d.tmax, tmin: d.tmin, yagis: 0, et0: d.et0, etc: 8, nem_acigi: 40, sulama: i === 2 ? 60 : 0 })),
  sulama: { netMm: 60, brutMm: 63, geleneksel: 120, tasarrufM3Ha: 570, yontem: "Yer altı damla sulama", verim: 0.95 },
  verim: { potential: 9, withPlan: 9, rainfed: 6, heatDays: 0, unit: "t/ha" },
  gubre: { needKgHa: 200, soilSupplyKgHa: 50, recommendKgHa: 150, bestDate: "2026-07-03", reason: "", splits: [] },
  ...over,
});

describe("16-day plan", () => {
  it("uses the irrigation card's method efficiency (e.g. subsurface drip 95 %)", () => {
    const maize = cropById("maize");
    const p = planIrrigation(maize, DEFAULT_SOIL, hotDry(16), null, "damla", RULES.irrigation.methods.yeraltiDamla.efficiency);
    expect(p.efficiency).toBe(0.95);
    expect(p.totalGross).toBeCloseTo(p.totalNet / 0.95, 0);
  });
  it("rule-based nitrogen is given per dekar", () => {
    const n = decideWithRules(ctx()).kararlar.find((k) => k.tur === "gübre")!;
    expect(n.birim).toBe("kg N/da");
    expect(n.miktar).toBe(15);
    expect(n.eylem).toMatch(/15 kg N\/da/);
  });
  it("the guard caps nitrogen in the unit the decision uses", () => {
    const out = (miktar: number, birim: string): AgentOutput => ({ ozet: "", uyarilar: [], iklim2050: "", kararlar: [{ tur: "gübre", baslik: "Azot", eylem: "", tarih: null, miktar, birim, guven: 0.8, gerekce: "", kaynaklar: [] }] });
    expect(guard(out(40, "kg N/da"), ctx(), "ai").kararlar[0].miktar).toBe(18); // 150 kg/ha × 1.2 = 18 kg/da
    expect(guard(out(15, "kg N/da"), ctx(), "ai").duzeltmeler).toEqual([]);
    expect(guard(out(400, "kg N/ha"), ctx(), "ai").kararlar[0].miktar).toBe(180); // a decision still in hectares
  });
});

describe("guard: out-of-season heat stress", () => {
  const heat = (): AgentOutput => ({ ozet: "", uyarilar: [], iklim2050: "", kararlar: [{ tur: "koruma", baslik: "Isı stresi takibi", eylem: "Sıcak saatlerde sulayın", tarih: null, miktar: null, birim: null, guven: 0.6, gerekce: "", kaynaklar: [] }] });
  it("a heat-stress decision without any hot day is removed and reported", () => {
    const cold = ctx({ tahmin16: ctx().tahmin16.map((d) => ({ ...d, tmax: 8 })) });
    const g = guard(heat(), cold, "ai");
    expect(g.kararlar).toEqual([]);
    expect(g.duzeltmeler[0]).toMatch(/ısı stresi kararı kaldırıldı/);
  });
  it("kept when the forecast has a hot day", () => {
    expect(guard(heat(), ctx(), "ai").kararlar).toHaveLength(1); // fixture has 34 °C days
  });
});

describe("analysis steps follow the loop's crop", () => {
  it("step 3 names the chosen crop, not the panel's comparison set", async () => {
    const { buildDecisionTrace } = await import("../modules/aiAdvisorService");
    const comparison = { crops: [{ name: "Fındık", dims: { water: { detail: "700 mm/sezon" } } }] } as never;
    const t = buildDecisionTrace({ province: "Giresun", weather: null, drought: null, comparison, alternatives: null, risks: null, mode: "ai", decisions: 4,
      crop: { name: "Buğday", needMm: 450, effectiveRainMm: 700, method: "Yağmurlama sulama", irrigationMm: 0 } });
    expect(t[2]).toMatch(/^Buğday için sezonluk su ihtiyacı 450 mm/);
    expect(t[2]).toMatch(/yağış ihtiyacı karşılıyor/);
    expect(t.join(" ")).not.toMatch(/Fındık/);
    expect(buildDecisionTrace({ province: "Giresun › Tirebolu", weather: { temp: 9, humidity: 80 } as never, drought: null, comparison: null, alternatives: null, risks: null, mode: "kural", decisions: 1 })[0]).toMatch(/^Giresun › Tirebolu ilçesinin/);
  });
});
