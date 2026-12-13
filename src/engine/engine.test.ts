import { describe, expect, it } from "vitest";
import { cropById } from "../data/crops";
import { DEFAULT_SOIL, forecastYield, planFertilizer, planIrrigation, rankCrops, stageOn, suitability, type DayWeather } from "./engine";

const konya = { meanTemp: 11.8, annualPrecip: 320, annualEt0: 1150, gdd10: 1500, frostDays: 100, hotDays: 15, absMin: -18 };
const rize = { meanTemp: 14.2, annualPrecip: 2200, annualEt0: 750, gdd10: 1600, frostDays: 5, hotDays: 0, absMin: -4 };
const hotDry = (n: number, start = "2026-07-01"): DayWeather[] =>
  Array.from({ length: n }, (_, i) => ({ date: new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10), tmax: 36, tmin: 20, precip: 0, et0: 7 }));

describe("suitability", () => {
  it("tea fits Rize, not Konya", () => {
    expect(suitability(cropById("tea"), rize).score).toBeGreaterThan(70);
    expect(suitability(cropById("tea"), konya).score).toBeLessThan(30);
  });
  it("wheat ranks high in Konya but needs irrigation flag", () => {
    const w = suitability(cropById("wheat"), konya);
    expect(w.needsIrrigation).toBe(true);
    expect(rankCrops(konya).slice(0, 6).map((s) => s.crop.id)).toContain("wheat");
  });
});

describe("FAO-56 stages", () => {
  it("maize mid-season Kc in July", () => {
    const s = stageOn(cropById("maize"), new Date("2026-07-01"));
    expect(s.stage).toBe("orta");
    expect(s.kc).toBe(1.2);
  });
  it("maize is out of season in December", () => {
    expect(stageOn(cropById("maize"), new Date("2026-12-12")).inSeason).toBe(false);
  });
});

describe("irrigation + yield", () => {
  const maize = cropById("maize");
  const plan = planIrrigation(maize, DEFAULT_SOIL, hotDry(16), null, "damla");
  it("schedules irrigation when depletion reaches RAW", () => {
    expect(plan.totalNet).toBeGreaterThan(0);
    // ETc 8.4 mm/day * 16 days, plus initial RAW/2 depletion, bounded
    expect(plan.etcTotal).toBeCloseTo(1.2 * 7 * 16, 0);
    expect(plan.days.every((d) => d.depletion <= plan.taw)).toBe(true);
  });
  it("drip saves water vs traditional surface schedule", () => {
    expect(plan.savedM3PerHa).toBeGreaterThan(0);
  });
  it("rainfed yield is below irrigated yield under drought", () => {
    const y = forecastYield(maize, 80, plan);
    expect(y.rainfed).toBeLessThan(y.withPlan);
    expect(y.heatDays).toBe(16);
  });
  it("no irrigation out of season", () => {
    const p = planIrrigation(maize, DEFAULT_SOIL, hotDry(16, "2026-12-01"), null, "damla");
    expect(p.totalNet).toBe(0);
    expect(p.savedM3PerHa).toBe(0); // no fake savings when nothing needs irrigating
  });
});

describe("fertilizer", () => {
  it("avoids days before heavy rain", () => {
    const days = hotDry(5, "2026-05-10").map((d, i) => ({ ...d, tmax: 25, precip: i === 1 ? 20 : 0 }));
    const f = planFertilizer(cropById("maize"), DEFAULT_SOIL, 9, days, stageOn(cropById("maize"), new Date("2026-05-10")));
    expect(f.recommendKgHa).toBeGreaterThan(0);
    expect(f.bestDate).toBe(days[2].date);
  });
  it("recommends (uptake − soil supply) / use efficiency, capped", () => {
    const day = hotDry(3, "2026-12-01").map((d) => ({ ...d, tmax: 10 }));
    const wheat = planFertilizer(cropById("wheat"), DEFAULT_SOIL, 2.9, day, stageOn(cropById("wheat"), new Date("2026-12-01")));
    expect(wheat.soilSupplyKgHa).toBe(50); // default SOC 10 g/kg
    expect(wheat.recommendKgHa).toBe(Math.round((Math.round(2.9 * 25) - 50) / 0.5)); // 45 kg/ha = 4.5 kg/da
    const maize = planFertilizer(cropById("maize"), DEFAULT_SOIL, 9.5, hotDry(3, "2026-05-10").map((d) => ({ ...d, tmax: 25 })), stageOn(cropById("maize"), new Date("2026-05-10")));
    expect(maize.recommendKgHa).toBe(250); // (190 − 50) / 0.5 = 280, capped at 250 kg/ha (25 kg/da)
  });
  it("legumes need only starter N", () => {
    const f = planFertilizer(cropById("chickpea"), DEFAULT_SOIL, 1.3, hotDry(3), stageOn(cropById("chickpea"), new Date("2026-04-01")));
    expect(f.needKgHa).toBe(20);
  });
});
