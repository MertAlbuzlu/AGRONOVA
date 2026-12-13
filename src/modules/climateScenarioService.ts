// What-if climate simulator: shift temperature and precipitation, recompute suitability, water and drought for a province.
// The climate response per degree is a documented simplification (config/agriRules.ts → scenario), not a climate model:
// results are scenario calculations on today's data, not forecasts.
import { RULES } from "../config/agriRules";
import type { ClimateSummary } from "../engine/engine";
import type { AgriData } from "../engine/planting";
import { buildProvinceProfile, type ProvinceProfile } from "../domain/profile";
import { analyzeDrought, type DroughtAnalysis } from "./waterDroughtService";
import { scoreCrop, type CropScore } from "./cropComparisonService";

export interface Scenario { dT: number; dP: number }
export const BASE_SCENARIO: Scenario = { dT: 0, dP: 0 };
export const isBase = (s: Scenario) => s.dT === 0 && s.dP === 0;

const snap = (v: number, step: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(v / step) * step)) + 0; // + 0 turns -0 into 0

export interface Preset { id: "base" | "y2050" | "drought"; label: string; scenario: Scenario; note: string }
export function presets(climate: { now: ClimateSummary; y2050: ClimateSummary } | null): Preset[] {
  const s = RULES.scenario;
  const out: Preset[] = [{ id: "base", label: "Bugün (Baz)", scenario: BASE_SCENARIO, note: "NASA POWER 2016–2025 (10 yıl) ortalaması" }];
  if (climate) {
    const dT = snap(climate.y2050.meanTemp - climate.now.meanTemp, s.temp.step, s.temp.min, s.temp.max);
    const dP = snap(((climate.y2050.annualPrecip - climate.now.annualPrecip) / climate.now.annualPrecip) * 100, s.precip.step, s.precip.min, s.precip.max);
    out.push({ id: "y2050", label: "2050 Projeksiyonu", scenario: { dT, dP }, note: "Dünya Bankası CCKP, CMIP6 SSP2-4.5, 2040–2059 (kaydırıcı adımlarına yuvarlandı)" });
  }
  out.push({ id: "drought", label: `Şiddetli Kuraklık (+${s.severeDrought.dT}°C, ${s.severeDrought.dP}% Yağış)`, scenario: { ...s.severeDrought }, note: "Stres testi" });
  return out;
}

/** Shifted climate. ET₀ follows Hargreaves' temperature term (T + 17.8), so crop water need rises with warming. */
export function applyScenario(c: ClimateSummary, { dT, dP }: Scenario): ClimateSummary & { et0Ratio: number } {
  const s = RULES.scenario;
  const et0Ratio = (c.meanTemp + dT + 17.8) / (c.meanTemp + 17.8);
  return {
    meanTemp: Math.round((c.meanTemp + dT) * 10) / 10,
    annualPrecip: Math.round(c.annualPrecip * (1 + dP / 100)),
    annualEt0: c.annualEt0 == null ? null : Math.round(c.annualEt0 * et0Ratio),
    gdd10: Math.round(c.gdd10 + dT * s.gddPerDegree),
    frostDays: Math.max(0, Math.round(c.frostDays - dT * s.frostDaysPerDegree)),
    hotDays: Math.round(c.hotDays + dT * s.hotDaysPerDegree),
    absMin: Math.round((c.absMin + dT) * 10) / 10,
    et0Ratio,
  };
}

/** Province profile under a scenario: shifted climate and crop water needs scaled with ET₀. */
export function scenarioProfile(agri: AgriData, province: string, climate: { now: ClimateSummary; y2050: ClimateSummary }, s: Scenario): { profile: ProvinceProfile; climate: ClimateSummary } {
  const today = buildProvinceProfile(agri, province, climate);
  if (isBase(s)) return { profile: today, climate: climate.now };
  const shifted = applyScenario(climate.now, s);
  const scaled: AgriData = { ...agri, catalog: agri.catalog.map((c) => ({ ...c, waterNeed: Math.round(c.waterNeed * shifted.et0Ratio) })) };
  // Water balance on today's growing season: warming may move the calendar, but must not move more rain into the season.
  const seasonOf = (key: string) => { const p = today.productSuitabilityMap[key]; return p.calendar.plantingMonths.length ? p.calendar.plantingMonths : p.crop.windows["ılıman"]; };
  return { profile: buildProvinceProfile(scaled, province, { now: shifted, y2050: climate.y2050 }, seasonOf), climate: shifted };
}

export interface ScoreDelta { key: string; name: string; icon: string; base: number; scenario: number; delta: number; why: string; waterNeed: number; resilience: number }
export interface ScenarioResult {
  scenario: Scenario;
  climate: ClimateSummary;
  baseClimate: ClimateSummary; // today's climate (real data), next to the shifted one
  profile: ProvinceProfile;
  baseProfile: ProvinceProfile; // today's profile, for things tied to the real forecast
  drought: DroughtAnalysis;
  baseDrought: DroughtAnalysis;
  scores: Record<string, CropScore>;
  baseScores: Record<string, CropScore>;
  atRisk: ScoreDelta[];
  resilient: ScoreDelta[];
}

export function runScenario(agri: AgriData, province: string, climate: { now: ClimateSummary; y2050: ClimateSummary }, s: Scenario, today = new Date()): ScenarioResult {
  const base = scenarioProfile(agri, province, climate, BASE_SCENARIO);
  const sim = isBase(s) ? base : scenarioProfile(agri, province, climate, s);
  const baseDrought = analyzeDrought(base.climate);
  const drought = isBase(s) ? baseDrought : analyzeDrought(sim.climate);
  const keys = Object.keys(base.profile.productSuitabilityMap);
  const baseScores = Object.fromEntries(keys.map((k) => [k, scoreCrop(base.profile.productSuitabilityMap[k], base.climate, baseDrought, today)]));
  const cfg = RULES.scenario;
  const gap = (p: ProvinceProfile, k: string) => p.productSuitabilityMap[k].waterBalance.requirement - p.productSuitabilityMap[k].waterBalance.effectiveRain;
  const capped = new Set<string>();
  const scores = isBase(s) ? baseScores : Object.fromEntries(keys.map((k) => {
    const n = scoreCrop(sim.profile.productSuitabilityMap[k], sim.climate, drought, today);
    if (gap(sim.profile, k) - gap(base.profile, k) >= cfg.capGainWhenGapGrowsMm && n.overall > baseScores[k].overall) { capped.add(k); return [k, { ...n, overall: baseScores[k].overall }]; }
    return [k, n];
  }));
  const deltas: ScoreDelta[] = keys.filter((k) => base.profile.productSuitabilityMap[k].status === "YESIL").map((k) => {
    const b = baseScores[k], n = scores[k];
    const worst = (["water", "resilience", "conditions"] as const).map((d) => ({ d, diff: n.dims[d].score - b.dims[d].score })).sort((x, y) => x.diff - y.diff)[0];
    const why = capped.has(k) ? "ısınma sezonu açsa da su açığı büyüyor; puan artışı sayılmadı" : n.overall < b.overall
      ? worst.d === "water" ? "su ihtiyacı artıyor, yağış karşılamıyor" : worst.d === "resilience" ? "sıcak/kurak koşullara dayanıklılığı azalıyor" : "iklim sınırlarına yaklaşıyor"
      : "su ve sıcaklık değişimine dayanıklı";
    return { key: k, name: n.name, icon: n.icon, base: b.overall, scenario: n.overall, delta: n.overall - b.overall, why, waterNeed: sim.profile.productSuitabilityMap[k].waterBalance.requirement, resilience: n.dims.resilience.score };
  });
  const atRisk = deltas.filter((d) => d.delta <= -cfg.riskDrop).sort((a, b) => a.delta - b.delta).slice(0, cfg.listMax);
  // Resilient alternatives: still viable, losing least (or gaining), and not thirsty (need ≤ median of the province's crops).
  const needs = deltas.map((d) => d.waterNeed).sort((a, b) => a - b);
  const medianNeed = needs[Math.floor(needs.length / 2)] ?? Infinity;
  const resilient = deltas.filter((d) => d.scenario >= cfg.resilientMinScore && d.delta > -cfg.riskDrop && d.waterNeed <= medianNeed)
    .sort((a, b) => b.delta - a.delta || a.waterNeed - b.waterNeed || b.scenario - a.scenario).slice(0, cfg.listMax);
  return { scenario: s, climate: sim.climate, baseClimate: base.climate, profile: sim.profile, baseProfile: base.profile, drought, baseDrought, scores, baseScores, atRisk, resilient };
}
