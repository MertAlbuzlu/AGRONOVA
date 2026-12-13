// AGRI BRAIN computation engine: deterministic, science-based numbers that the AI layer reasons over.
import { RULES } from "../config/agriRules";
import { CROPS, type Crop } from "../data/crops";

export interface ClimateSummary {
  meanTemp: number;
  annualPrecip: number;
  annualEt0: number | null;
  gdd10: number;
  frostDays: number;
  hotDays: number;
  absMin: number;
}

export interface Suitability {
  crop: Crop;
  score: number; // 0-100
  needsIrrigation: boolean;
  limits: string[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// --- 1. Climate suitability (ECOCROP-style limiting factors) ---
export function suitability(crop: Crop, c: ClimateSummary): Suitability {
  const limits: string[] = [];
  let s = 1;
  const [lo, hi] = crop.tMean;
  if (c.meanTemp < lo) { s *= clamp(1 - (lo - c.meanTemp) * 0.2, 0, 1); limits.push(`ortalama sıcaklık düşük (${c.meanTemp}°C)`); }
  if (c.meanTemp > hi) { s *= clamp(1 - (c.meanTemp - hi) * 0.2, 0, 1); limits.push(`ortalama sıcaklık yüksek (${c.meanTemp}°C)`); }
  // Optimum in the middle of the range: edges score up to 15% lower.
  const mid = (lo + hi) / 2, half = (hi - lo) / 2;
  s *= 1 - 0.15 * clamp(Math.abs(c.meanTemp - mid) / half, 0, 1);
  if (c.absMin < crop.absMinTol) { s *= clamp(1 - (crop.absMinTol - c.absMin) * 0.1, 0.2, 1); limits.push(`don riski (en düşük ${c.absMin}°C)`); }
  if (c.annualPrecip > crop.rainMax) { s *= clamp(1 - (c.annualPrecip - crop.rainMax) / crop.rainMax, 0.3, 1); limits.push(`aşırı yağış (${c.annualPrecip} mm), hastalık riski`); }
  if (c.hotDays > crop.hotDaysMax) { s *= clamp(1 - (c.hotDays - crop.hotDaysMax) / 60, 0.2, 1); limits.push(`aşırı sıcak gün sayısı ${c.hotDays}/yıl`); }
  if (c.gdd10 < crop.gddMin) { s *= clamp(c.gdd10 / crop.gddMin, 0, 1) ** 1.5; limits.push(`yetersiz sıcaklık birikimi (${c.gdd10} GDD)`); }
  const needsIrrigation = c.annualPrecip < crop.rainMin;
  if (needsIrrigation) { s *= 0.8; limits.push(`yağış ${c.annualPrecip} mm, sulama gerekir`); }
  return { crop, score: Math.round(s * 100), needsIrrigation, limits };
}

export const rankCrops = (c: ClimateSummary) =>
  CROPS.map((crop) => suitability(crop, c)).sort((a, b) => b.score - a.score);

// --- 2. Growth stage + FAO-56 crop coefficient ---
export interface StageInfo { inSeason: boolean; day: number; stage: "başlangıç" | "gelişme" | "orta" | "son" | "sezon dışı"; kc: number; seasonStart: Date }

export function stageOn(crop: Crop, date: Date): StageInfo {
  const total = crop.stages.reduce((a, b) => a + b, 0);
  // Season starts on the 1st of sowMonth; pick the most recent start.
  let start = new Date(date.getFullYear(), crop.sowMonth - 1, 1);
  if (start > date) start = new Date(date.getFullYear() - 1, crop.sowMonth - 1, 1);
  const day = Math.floor((date.getTime() - start.getTime()) / 86400000);
  const [ini, dev, mid] = crop.stages;
  const [kIni, kMid, kEnd] = crop.kc;
  if (day >= total) return { inSeason: false, day, stage: "sezon dışı", kc: 0, seasonStart: start };
  if (day < ini) return { inSeason: true, day, stage: "başlangıç", kc: kIni, seasonStart: start };
  if (day < ini + dev) return { inSeason: true, day, stage: "gelişme", kc: kIni + ((day - ini) / dev) * (kMid - kIni), seasonStart: start };
  if (day < ini + dev + mid) return { inSeason: true, day, stage: "orta", kc: kMid, seasonStart: start };
  const late = crop.stages[3];
  return { inSeason: true, day, stage: "son", kc: kMid + ((day - ini - dev - mid) / late) * (kEnd - kMid), seasonStart: start };
}

// --- 3. Soil ---
export type Texture = "kumlu" | "tınlı" | "killi";
export interface Soil { texture: Texture; clay: number; sand: number; soc: number; source: string }
const SOIL_PARAMS: Record<Texture, { fc: number; wp: number }> = {
  kumlu: { fc: 0.17, wp: 0.07 },
  tınlı: { fc: 0.3, wp: 0.15 },
  killi: { fc: 0.38, wp: 0.22 },
};
export const textureOf = (clay: number, sand: number): Texture => (sand > 65 ? "kumlu" : clay > 40 ? "killi" : "tınlı");
export const DEFAULT_SOIL: Soil = { texture: "tınlı", clay: 25, sand: 40, soc: 10, source: "varsayılan (tınlı)" };

// --- 4. Irrigation: FAO-56 daily root-zone water balance over the forecast window ---
export interface DayWeather { date: string; tmax: number; tmin: number; precip: number; et0: number }
export interface IrrigationDay extends DayWeather { kc: number; etc: number; pe: number; depletion: number; irrigation: number; stage: StageInfo["stage"] }
export interface IrrigationPlan {
  days: IrrigationDay[];
  taw: number; raw: number;
  totalNet: number; totalGross: number; // mm
  traditionalGross: number; // mm, fixed-schedule surface irrigation over same window
  savedM3PerHa: number;
  etcTotal: number; etaRainfed: number; // mm, for yield model
  efficiency: number;
}

export const EFFICIENCY = { damla: 0.9, yağmurlama: 0.75, salma: 0.5 } as const;
export type Method = keyof typeof EFFICIENCY;

export function planIrrigation(crop: Crop, soil: Soil, days: DayWeather[], soilMoisture: number | null, method: Method, efficiency?: number): IrrigationPlan {
  const { fc, wp } = SOIL_PARAMS[soil.texture];
  const taw = 1000 * (fc - wp) * crop.rootDepth;
  const raw = crop.p * taw;
  // Initial depletion from measured soil moisture (m3/m3); fallback half of RAW.
  let dr = soilMoisture != null ? clamp((fc - soilMoisture) * 1000 * crop.rootDepth, 0, taw) : raw / 2;
  let drRainfed = dr;
  const eff = efficiency ?? EFFICIENCY[method]; // efficiency: from RULES.irrigation (the card's 5 methods)
  let totalNet = 0, etcTotal = 0, etaRainfed = 0, seasonDays = 0;
  const out: IrrigationDay[] = days.map((d) => {
    const st = stageOn(crop, new Date(d.date));
    const etc = st.inSeason ? st.kc * d.et0 : 0;
    const pe = d.precip > 2 ? 0.8 * d.precip : 0;
    // Rainfed shadow balance (for yield-loss comparison): Ks reduces ET when depletion > RAW.
    const ks = drRainfed > raw ? clamp((taw - drRainfed) / ((1 - crop.p) * taw), 0, 1) : 1;
    etaRainfed += etc * ks;
    drRainfed = clamp(drRainfed - pe + etc * ks, 0, taw);
    dr = clamp(dr - pe + etc, 0, taw);
    let irrigation = 0;
    if (st.inSeason && dr >= raw) { irrigation = dr; dr = 0; totalNet += irrigation; }
    etcTotal += etc;
    if (st.inSeason) seasonDays++;
    return { ...d, kc: +st.kc.toFixed(2), etc: +etc.toFixed(1), pe: +pe.toFixed(1), depletion: +dr.toFixed(1), irrigation: +irrigation.toFixed(1), stage: st.stage };
  });
  // Traditional baseline, only when the crop actually needs irrigation in this window: surface (salma)
  // irrigation every 7 days ~60 mm, never less than the same need delivered at surface efficiency 0.5.
  const traditionalGross = totalNet > 0 ? Math.max(Math.ceil(seasonDays / 7) * 60, totalNet / EFFICIENCY.salma) : 0;
  const totalGross = totalNet / eff;
  return {
    days: out, taw: +taw.toFixed(0), raw: +raw.toFixed(0),
    totalNet: +totalNet.toFixed(1), totalGross: +totalGross.toFixed(1),
    traditionalGross, savedM3PerHa: Math.max(0, Math.round((traditionalGross - totalGross) * 10)),
    etcTotal: +etcTotal.toFixed(1), etaRainfed: +etaRainfed.toFixed(1), efficiency: eff,
  };
}

// --- 5. Yield: FAO-33  1 - Ya/Ym = Ky (1 - ETa/ETm), plus heat-stress penalty ---
export interface YieldForecast { potential: number; withPlan: number; rainfed: number; heatDays: number; unit: string }

export function forecastYield(crop: Crop, suit: number, plan: IrrigationPlan): YieldForecast {
  const ym = crop.typicalYield * (0.6 + 0.4 * (suit / 100));
  const heatDays = plan.days.filter((d) => (d.stage === "orta" || d.stage === "gelişme") && d.tmax >= crop.heatLimit).length;
  const heat = clamp(1 - heatDays * 0.02, 0.7, 1);
  const ratio = plan.etcTotal > 0 ? plan.etaRainfed / plan.etcTotal : 1;
  const rainfed = ym * clamp(1 - crop.ky * (1 - ratio), 0, 1) * heat;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return { potential: r1(ym), withPlan: r1(ym * heat), rainfed: r1(rainfed), heatDays, unit: crop.yieldUnit };
}

// --- 6. Fertilizer: nitrogen balance + timing that avoids leaching rain and heat ---
export interface FertilizerPlan { needKgHa: number; soilSupplyKgHa: number; recommendKgHa: number; bestDate: string | null; reason: string; splits: { stage: string; share: number }[] }

export function planFertilizer(crop: Crop, soil: Soil, targetYield: number, days: DayWeather[], st: StageInfo): FertilizerPlan {
  const need = crop.legume ? 20 : Math.round(targetYield * crop.nPerTon);
  const soilSupply = Math.round(clamp(20 + 3 * soil.soc, 20, 80));
  const recommend = Math.round(clamp((need - soilSupply) / RULES.fertilizer.nUseEfficiency, 0, RULES.fertilizer.maxKgHa));
  const splits = crop.legume ? [{ stage: "ekim", share: 1 }] : [{ stage: "ekim/başlangıç", share: 0.3 }, { stage: "gelişme", share: 0.5 }, { stage: "orta öncesi", share: 0.2 }];
  if (!st.inSeason || recommend === 0) {
    return { needKgHa: need, soilSupplyKgHa: soilSupply, recommendKgHa: recommend, bestDate: null, reason: st.inSeason ? "Toprak azotu yeterli" : "Ürün sezon dışında", splits };
  }
  // Best day: no >10 mm rain that day or within the next 2 days (leaching), Tmax < 30 (volatilisation).
  const ok = days.findIndex((d, i) => d.tmax < 30 && days.slice(i, i + 3).every((x) => x.precip < 10));
  return {
    needKgHa: need, soilSupplyKgHa: soilSupply, recommendKgHa: recommend,
    bestDate: ok >= 0 ? days[ok].date : null,
    reason: ok >= 0 ? "Yıkanmaya yol açacak yağış ve buharlaşmaya yol açacak sıcaklık yok" : "16 gün içinde uygun pencere yok",
    splits,
  };
}
