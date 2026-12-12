// Side-by-side crop comparison on four 0-100 dimensions, each with the data and rule it comes from. Pure functions.
import { RULES } from "../config/agriRules";
import type { ClimateSummary } from "../engine/engine";
import type { ProductSuitability, ProvinceProfile } from "../domain/profile";
import type { DroughtAnalysis } from "./waterDroughtService";
import { dative } from "./tr";

export type Dimension = "water" | "resilience" | "conditions" | "season";
export const DIMENSION_LABEL: Record<Dimension, string> = {
  water: "Su tüketimi ve verimliliği",
  resilience: "İklim dayanıklılığı",
  conditions: "Yetiştirme koşulları",
  season: "Yetiştirme dönemi uygunluğu",
};
export interface DimensionScore { score: number; label: string; detail: string; basis: string }
export interface CropScore {
  key: string; name: string; icon: string; grows: boolean;
  overall: number;
  dims: Record<Dimension, DimensionScore>;
}
export interface ComparisonResult {
  crops: CropScore[];
  winner: string | null;
  tie: boolean;
  reason: string;
  uncertain: boolean;
  missing: string[];
}

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
export const scoreLabel = (s: number) => (s >= 75 ? "Çok iyi" : s >= 55 ? "İyi" : s >= 35 ? "Orta" : "Zayıf");
const dim = (score: number, detail: string, basis: string): DimensionScore => ({ score: clamp(score), label: scoreLabel(clamp(score)), detail, basis });

/** Months from `month` until the next planting month (0 = open now), null if the crop has no window. */
export function monthsUntilPlanting(plantingMonths: number[], month: number): number | null {
  if (!plantingMonths.length) return null;
  return Math.min(...plantingMonths.map((m) => (m - month + 12) % 12));
}

export function scoreCrop(p: ProductSuitability, climate: ClimateSummary, drought: DroughtAnalysis | null, today: Date): CropScore {
  const c = RULES.comparison;
  const need = p.waterBalance.requirement;
  const coverage = Math.min(1, p.waterBalance.effectiveRain / need);
  const water = dim(
    100 * (c.waterCoverageWeight * coverage + (1 - c.waterCoverageWeight) * Math.max(0, 1 - need / c.waterNeedRefMm)),
    `${need} mm/sezon (${need} m³/dekar) · yağış ihtiyacın %${Math.round(coverage * 100)}'ini karşılar`,
    "FAO mevsimlik su tüketimi + NASA POWER yağışı (sezon payı)",
  );

  const margin = climate.absMin - p.crop.absMinTol;
  const frost = Math.max(0, Math.min(1, (margin - c.frostMarginZeroC) / (c.frostMarginFullC - c.frostMarginZeroC)));
  const heat = Math.min(1, climate.gdd10 / p.crop.gddMin);
  const dryFit = Math.min(1, climate.annualPrecip / (need * 1.2));
  const hotPenalty = Math.min(c.hotDayPenaltyMax, climate.hotDays * c.hotDayPenalty);
  const resilience = dim(
    100 * (0.4 * frost + 0.3 * heat + 0.3 * dryFit) - hotPenalty,
    `Kış en düşük ${climate.absMin} °C (ürün ${p.crop.absMinTol} °C'ye dayanır) · sıcaklık toplamı %${Math.round(heat * 100)} · yağış/ihtiyaç %${Math.round(dryFit * 100)}${climate.hotDays ? ` · ${climate.hotDays} gün 35 °C+` : ""}${drought ? ` · kuraklık ${drought.droughtRiskLevel.toLowerCase()}` : ""}`,
    "NASA POWER iklim özeti + ürün dayanım sınırları (katalog)",
  );

  const conditions = dim(p.score, p.reason[0] ?? "", "TÜİK il üretimi + iklim sınırları (uygulamanın uygunluk sınıflandırması)");

  const ahead = monthsUntilPlanting(p.calendar.plantingMonths, today.getMonth() + 1);
  const table = c.seasonScoreByMonthsAhead;
  const season = ahead == null
    ? dim(0, "Bu iklim tipinde ekim takvimi yok", "Ekim takvimi (katalog, kış tipi)")
    : dim(table[Math.min(ahead, table.length - 1)], ahead === 0 ? `Ekim dönemi şimdi açık (${p.calendar.plantingPeriod.join(", ")})` : `Ekime ${ahead} ay var (${p.calendar.plantingPeriod.join(", ")})`, "Ekim takvimi (katalog, kış tipi) + bugünün tarihi");

  const w = c.weights;
  const overall = clamp(w.water * water.score + w.resilience * resilience.score + w.conditions * conditions.score + w.season * season.score);
  return { key: p.crop.key, name: p.crop.name, icon: p.crop.icon, grows: p.status === "YESIL", overall, dims: { water, resilience, conditions, season } };
}

export function compareCrops(profile: ProvinceProfile | null, keys: string[], climate: ClimateSummary | null, drought: DroughtAnalysis | null, today = new Date()): ComparisonResult {
  const missing: string[] = [];
  if (!profile) missing.push("il seçilmedi");
  if (!climate) missing.push("il iklim verisi yok");
  const wanted = [...new Set(keys)].slice(0, RULES.comparison.maxCompared);
  const found = profile ? wanted.filter((k) => profile.productSuitabilityMap[k]) : [];
  wanted.filter((k) => !found.includes(k)).forEach((k) => missing.push(`${k}: ürün verisi yok`));
  if (found.length < 2) missing.push("karşılaştırma için en az 2 ürün gerekir");
  missing.push("toprak analizi skorlara dahil değil (il merkezi verisi yok)");
  if (!profile || !climate || found.length < 2) {
    return { crops: profile && climate ? found.map((k) => scoreCrop(profile.productSuitabilityMap[k], climate, drought, today)) : [], winner: null, tie: false, reason: "Veri eksik olduğu için kesin bir sonuç verilemiyor.", uncertain: true, missing };
  }
  const crops = found.map((k) => scoreCrop(profile.productSuitabilityMap[k], climate, drought, today)).sort((a, b) => b.overall - a.overall);
  const [a, b] = crops;
  const tie = a.overall - b.overall < RULES.comparison.tieMargin;
  const reason = tie ? `${a.name} ile ${b.name} birbirine çok yakın (${a.overall} - ${b.overall}); seçimde yerel deneyim ve pazar belirleyici olabilir.` : winnerSentence(a, b);
  return { crops, winner: tie ? null : a.key, tie, reason, uncertain: false, missing };
}

function winnerSentence(a: CropScore, b: CropScore): string {
  const adv = (Object.keys(a.dims) as Dimension[]).map((d) => ({ d, diff: a.dims[d].score - b.dims[d].score })).filter((x) => x.diff > 3).sort((x, y) => y.diff - x.diff).slice(0, 2);
  const words: Record<Dimension, string> = { water: "su ihtiyacı daha düşük", resilience: "iklime daha dayanıklı", conditions: "bölge koşullarına daha uygun", season: "ekim dönemi daha uygun" };
  const why = adv.length ? adv.map((x) => words[x.d]).join(" ve ") : "toplam skoru daha yüksek";
  return `${a.name} öne çıkıyor: ${dative(b.name)} göre ${why} (toplam ${a.overall}/100'e karşı ${b.overall}/100).`;
}

/** Default crops to compare for a province: its largest crops that are in the catalogue. */
export const defaultCompareKeys = (profile: ProvinceProfile | null, n = 3) => (profile ? profile.top4Products.slice(0, n) : []);
