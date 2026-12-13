// Unit tests of the five decision modules. Real data from public/data (TÜİK, NASA POWER, catalogue); forecasts are fixtures.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import type { AgriData } from "../engine/planting";
import type { ClimateSummary, DayWeather } from "../engine/engine";
import { buildProvinceProfile } from "../domain/profile";
import { RULES } from "../config/agriRules";
import { compareCrops, monthsUntilPlanting, scoreCrop } from "./cropComparisonService";
import { analyzeDrought, lowerWaterAlternatives, sustainabilityKpis } from "./waterDroughtService";
import { cropRisks, operationWindows, rateHour, stageOf, type HourWeather } from "./agriRiskService";
import { applyScenario, presets, runScenario } from "./climateScenarioService";
import { ablative, dative } from "./tr";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const provinces = read("provinces.json").provinces as { name: string; climate: { now: ClimateSummary; y2050: ClimateSummary } }[];
const climateOf = (name: string) => provinces.find((p) => p.name === name)!.climate;
const profileOf = (name: string) => buildProvinceProfile(agri, name, climateOf(name));
const DEC = new Date(2026, 11, 13, 8);
const vanClimate = climateOf("Van").now;
const vanDrought = analyzeDrought(vanClimate);

describe("cropComparisonService", () => {
  it("Van: Arpa (less water, more resilient) scores above Buğday and wins", () => {
    const r = compareCrops(profileOf("Van"), ["arpa", "bugday"], vanClimate, vanDrought, DEC);
    const arpa = r.crops.find((c) => c.key === "arpa")!, bugday = r.crops.find((c) => c.key === "bugday")!;
    expect(arpa.dims.water.score).toBeGreaterThan(bugday.dims.water.score); // 400 vs 450 mm/season
    expect(arpa.dims.resilience.score).toBeGreaterThanOrEqual(bugday.dims.resilience.score);
    expect(r.winner).toBe("arpa");
    expect(r.reason).toMatch(/^Arpa öne çıkıyor: buğdaya göre su ihtiyacı daha düşük/);
    expect(r.uncertain).toBe(false);
    expect(arpa.dims.water.basis).toMatch(/FAO/);
  });
  it("every score of every crop stays within 0-100 in several provinces", () => {
    for (const name of ["Van", "Giresun", "Konya", "Şanlıurfa", "Antalya", "Erzurum"]) {
      const pr = profileOf(name), c = climateOf(name).now, d = analyzeDrought(c);
      for (const p of Object.values(pr.productSuitabilityMap)) {
        const s = scoreCrop(p, c, d, DEC);
        for (const v of [s.overall, ...Object.values(s.dims).map((x) => x.score)]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
      }
    }
  });
  it("missing data never throws and is reported as uncertain", () => {
    expect(() => compareCrops(null, ["arpa", "bugday"], null, null, DEC)).not.toThrow();
    const none = compareCrops(null, ["arpa", "bugday"], null, null, DEC);
    expect(none).toMatchObject({ winner: null, uncertain: true });
    const one = compareCrops(profileOf("Van"), ["arpa", "yok-boyle-urun"], vanClimate, vanDrought, DEC);
    expect(one.uncertain).toBe(true);
    expect(one.missing.join(" ")).toMatch(/yok-boyle-urun/);
  });
  it("season fit counts months until the planting window", () => {
    expect(monthsUntilPlanting([10, 11], 12)).toBe(10);
    expect(monthsUntilPlanting([11, 12, 1], 12)).toBe(0);
    expect(monthsUntilPlanting([], 5)).toBeNull();
  });
});

describe("waterDroughtService", () => {
  const wet: ClimateSummary = { meanTemp: 14, annualPrecip: 1200, annualEt0: 900, gdd10: 2000, frostDays: 20, hotDays: 0, absMin: -5 };
  it("low precipitation and high temperature raise drought risk", () => {
    const dry: ClimateSummary = { ...wet, annualPrecip: 250, annualEt0: 1500, meanTemp: 20, hotDays: 45 };
    const a = analyzeDrought(wet), b = analyzeDrought(dry);
    expect(a.droughtRiskLevel).toBe("DUSUK");
    expect(b.droughtRiskLevel).toBe("KRITIK");
    expect(b.score).toBeGreaterThan(a.score);
    expect(b.waterBalance).toBe(250 - 1500);
  });
  it("estimates ET₀ from temperature when it is missing, and says so", () => {
    const d = analyzeDrought({ ...wet, annualEt0: null });
    expect(d.et0Estimated).toBe(true);
    expect(d.annualEt0).toBe(RULES.drought.et0FallbackBase + RULES.drought.et0FallbackPerC * 14);
    expect(d.basis.join(" ")).toMatch(/tahmini/);
  });
  it("suggests lower-water crops with the exact saving percentage", () => {
    const alt = lowerWaterAlternatives(profileOf("Van"), "sekerpancari", vanDrought);
    expect(alt.triggered).toBe(true);
    const arpa = alt.alternatives.find((a) => a.key === "arpa")!;
    expect(arpa.savingPct).toBe(Math.round((1 - 400 / 650) * 100)); // 38 %, from FAO seasonal water use
    expect(alt.alternatives.every((a) => a.needMm < 650)).toBe(true);
    expect(alt.message).toMatch(/şeker pancarına kıyasla.*Tahmini su tasarrufu: %38/);
  });
  it("no alternatives when there is no water pressure", () => {
    const alt = lowerWaterAlternatives(profileOf("Ardahan"), "arpa", analyzeDrought(climateOf("Ardahan").now)); // humid, rain covers barley
    expect(alt.triggered).toBe(false);
    expect(alt.alternatives).toEqual([]);
  });
  it("KPIs: crop-swap saving, resilience and irrigation-method saving (m³/da)", () => {
    const alt = lowerWaterAlternatives(profileOf("Van"), "sekerpancari", vanDrought);
    const k = sustainabilityKpis(alt, 70);
    expect(k.waterSaving.display).toBe("%38");
    expect(k.resilience.display).toBe("70/100");
    const d = alt.selected!.deficitMm;
    const drip = Math.round(d / 0.9), flood = Math.round(d / 0.5);
    expect(k.irrigation.value).toBe(flood - drip);
    expect(k.irrigation.display).toBe(`${(flood - drip).toLocaleString("tr-TR")} m³/da`);
    expect(k.irrigation.note).toBe(`Damla sulama, salmaya göre %${Math.round((1 - drip / flood) * 100)}`);
    expect(k.waterSaving.label).toBe("Ürün değişimiyle tasarruf");
    expect(sustainabilityKpis(lowerWaterAlternatives(null, null, null), null).waterSaving.display).toBe("—");
  });
});

const day = (date: string, tmin: number, tmax: number, precip = 0, et0 = 2): DayWeather => ({ date, tmin, tmax, precip, et0 });
const hour = (time: string, o: Partial<HourWeather> = {}): HourWeather => ({ time, temp: 18, humidity: 60, wind: 6, precipProb: 0, precip: 0, ...o });

describe("agriRiskService", () => {
  const apricot = profileOf("Malatya").productSuitabilityMap["kayisi"];
  it("frost during flowering gives a crop-specific high frost warning", () => {
    expect(stageOf(apricot, 4)).toBe("Çiçeklenme");
    const r = cropRisks(apricot, [day("2026-04-10", 3, 15), day("2026-04-11", -3, 12), day("2026-04-12", 1, 14)], new Date(2026, 3, 10));
    const frost = r.risks.find((x) => x.type === "DON")!;
    expect(frost.level).toBe("YUKSEK");
    expect(frost.message).toBe("Önümüzdeki 72 saatte beklenen -3 °C sıcaklık, Kayısı ürününün çiçeklenme evresi için yüksek don riski oluşturuyor.");
    expect(frost.basis).toMatch(/Open-Meteo/);
    expect(frost.action.length).toBeGreaterThan(10);
  });
  it("no frost warning for the same cold in a crop's dormant season", () => {
    const r = cropRisks(apricot, [day("2026-12-13", -3, 5), day("2026-12-14", -2, 6), day("2026-12-15", 0, 7)], DEC);
    expect(r.stage).toBe("Kış dinlenmesi");
    expect(r.risks.filter((x) => x.type === "DON")).toEqual([]);
  });
  it("strong wind makes spraying UYGUN_DEGIL; calm, mild hours are UYGUN", () => {
    expect(rateHour(hour("2026-12-14T09:00", { wind: 25 }), [], "ilaclama").status).toBe("UYGUN_DEGIL");
    expect(rateHour(hour("2026-12-14T09:00"), [], "ilaclama").status).toBe("UYGUN");
    expect(rateHour(hour("2026-12-14T09:00", { wind: 12 }), [], "ilaclama").status).toBe("DIKKATLI");
    expect(rateHour(hour("2026-12-14T09:00", { wind: 25 }), [], "ekim").status).toBe("UYGUN"); // tillage tolerates wind
    expect(rateHour(hour("2026-12-14T09:00", { temp: -2 }), [], "ilaclama").status).toBe("UYGUN_DEGIL"); // too cold to spray
    expect(rateHour(hour("2026-12-14T09:00", { temp: 7 }), [], "ilaclama").status).toBe("DIKKATLI");
  });
  it("groups hours into windows and writes a summary", () => {
    const hrs = Array.from({ length: 48 }, (_, i) => {
      const t = new Date(2026, 11, 13, i);
      const iso = `${t.getFullYear()}-12-${String(t.getDate()).padStart(2, "0")}T${String(t.getHours()).padStart(2, "0")}:00`;
      return hour(iso, { temp: t.getHours() >= 14 ? 31 : 18, wind: t.getHours() < 6 ? 2 : 6 });
    });
    const w = operationWindows(hrs, "ilaclama", new Date(2026, 11, 13, 0));
    expect(w.available).toBe(true);
    expect(w.intervals.some((x) => x.status === "UYGUN")).toBe(true);
    expect(w.summary).toMatch(/^Bugün 06\.00–14\.00 arası ilaçlama için koşullar uygun\. Bugün 14\.00 sonrasında sıcaklık 31 °C nedeniyle önerilmiyor\./);
  });
  it("missing hourly or daily data never crashes and invents nothing", () => {
    expect(operationWindows(null, "ilaclama", DEC)).toMatchObject({ available: false, intervals: [] });
    expect(operationWindows([], "ilaclama", DEC).available).toBe(false);
    expect(cropRisks(apricot, null, DEC)).toMatchObject({ risks: [], dataMissing: true });
    expect(cropRisks(null, [day("2026-12-13", -3, 5)], DEC).dataMissing).toBe(true);
  });
});

describe("climateScenarioService", () => {
  const van = climateOf("Van");
  it("applies the shifts to the climate", () => {
    const c = applyScenario(van.now, { dT: 2.5, dP: -30 });
    expect(c.annualPrecip).toBe(Math.round(van.now.annualPrecip * 0.7));
    expect(c.absMin).toBe(+(van.now.absMin + 2.5).toFixed(1));
    expect(c.annualEt0).toBeGreaterThan(van.now.annualEt0!);
    expect(c.hotDays).toBe(Math.round(2.5 * RULES.scenario.hotDaysPerDegree));
  });
  it("hotter and drier: a high-water crop loses score and drought worsens", () => {
    const s = runScenario(agri, "Van", van, { dT: 2.5, dP: -30 }, DEC);
    expect(s.scores.sekerpancari.overall).toBeLessThan(s.baseScores.sekerpancari.overall);
    expect(s.scores.yonca.dims.water.score).toBeLessThan(s.baseScores.yonca.dims.water.score);
    expect(s.drought.score).toBeGreaterThan(s.baseDrought.score);
    expect(s.profile.productSuitabilityMap.sekerpancari.waterBalance.requirement).toBeGreaterThan(650); // need rises with ET₀
  });
  it("lists crops at risk and resilient alternatives with correct deltas", () => {
    const s = runScenario(agri, "Van", van, { dT: 2.5, dP: -30 }, DEC);
    expect(s.atRisk.length).toBeGreaterThan(0);
    expect(s.resilient.length).toBeGreaterThan(0);
    const needs = Object.values(s.profile.productSuitabilityMap).filter((p) => s.baseProfile.productSuitabilityMap[p.crop.key].status === "YESIL").map((p) => p.waterBalance.requirement).sort((a, b) => a - b);
    expect(s.resilient.every((d) => d.waterNeed <= needs[Math.floor(needs.length / 2)])).toBe(true); // alternatives are not thirsty crops
    for (const d of [...s.atRisk, ...s.resilient]) expect(d.delta).toBe(s.scores[d.key].overall - s.baseScores[d.key].overall);
    expect(s.atRisk.every((d) => d.delta <= -RULES.scenario.riskDrop)).toBe(true);
    expect(s.resilient.every((d) => d.delta > -RULES.scenario.riskDrop)).toBe(true);
    // resilient crops hold up better than every crop at risk
    expect(Math.min(...s.resilient.map((d) => d.delta))).toBeGreaterThan(Math.max(...s.atRisk.map((d) => d.delta)));
  });
  it("base scenario changes nothing; 2050 preset comes from the CCKP deltas", () => {
    const s = runScenario(agri, "Van", van, { dT: 0, dP: 0 }, DEC);
    expect(s.atRisk).toEqual([]);
    expect(Object.keys(s.scores).every((k) => s.scores[k].overall === s.baseScores[k].overall)).toBe(true);
    const p = presets(van).find((x) => x.id === "y2050")!;
    expect(p.scenario.dT).toBe(1.5); // 10.8 → 12.5 °C (2016–2025 base), snapped to 0.5 steps
    expect(p.scenario.dP).toBe(0); // 433 → 430 mm
  });
});

describe("Turkish suffixes", () => {
  it("dative and ablative follow vowel harmony and buffers", () => {
    expect(dative("Buğday")).toBe("buğdaya");
    expect(dative("Şeker pancarı")).toBe("şeker pancarına");
    expect(ablative("Fındık")).toBe("fındıktan");
    expect(ablative("Elma")).toBe("elmadan");
    expect(dative("Fındık")).toBe("fındığa");
    expect(dative("Pamuk")).toBe("pamuğa");
    expect(dative("Arpa")).toBe("arpaya");
    expect(dative("Antep fıstığı")).toBe("antep fıstığına");
    expect(dative("Mısır (dane)")).toBe("mısıra");
  });
});

