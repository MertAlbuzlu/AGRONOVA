// Green / red product categorisation for a province.
// Evidence order: real TÜİK production > climate limits (winter cold, heat sum, planting calendar) > water.
import type { CatalogCrop, Regime } from "../data/catalog";
import type { ClimateSummary } from "../engine/engine";
import type { WaterBalance } from "./water";

export type SuitabilityStatus = "YESIL" | "KIRMIZI";
export type SuitabilityLevel = "YUKSEK" | "ORTA" | "DUSUK";

export interface SuitabilityResult {
  status: SuitabilityStatus;
  suitabilityLevel: SuitabilityLevel;
  score: number; // 0-100, for ranking and the bar
  reason: string[];
  risk2050: boolean;
}

export interface SuitabilityInput {
  crop: CatalogCrop;
  regime: Regime;
  now: ClimateSummary;
  y2050: ClimateSummary;
  localTon: number; // TÜİK, t/yr
  localShare: number; // % of national production
  water: WaterBalance;
}

export const MIN_LOCAL_TON = 50; // below this TÜİK production is noise, not evidence

export const STATUS_LABEL: Record<SuitabilityStatus, string> = { YESIL: "YETİŞİR", KIRMIZI: "YETİŞMEZ" };
export const LEVEL_LABEL: Record<SuitabilityLevel, string> = { YUKSEK: "Yüksek", ORTA: "Orta", DUSUK: "Düşük" };

const fmt = (n: number) => Math.round(n).toLocaleString("tr-TR");

function climateLimits(crop: CatalogCrop, regime: Regime, c: ClimateSummary): string[] {
  const out: string[] = [];
  if (c.absMin < crop.absMinTol) out.push(`Kış soğuğu fazla: en düşük ${c.absMin}°C, ürün ${crop.absMinTol}°C'ye kadar dayanır`);
  if (c.gdd10 < crop.gddMin * 0.9) out.push(`Yaz sıcaklığı yetersiz: ${fmt(c.gdd10)} gün-derece, ürün ${fmt(crop.gddMin)} ister`);
  if (crop.minAnnualPrecip && c.annualPrecip < crop.minAnnualPrecip) out.push(`Yıllık yağış yetersiz: ${fmt(c.annualPrecip)} mm, ürün en az ${fmt(crop.minAnnualPrecip)} mm ister`);
  if (crop.windows[regime].length === 0) out.push(`${regime} kışlı bölgelerde ekim/dikim takvimi yok`);
  return out;
}

export function classify({ crop, regime, now, y2050, localTon, localShare, water }: SuitabilityInput): SuitabilityResult {
  const limitsNow = climateLimits(crop, regime, now);
  const risk2050 = limitsNow.length === 0 && climateLimits(crop, regime, y2050).length > 0;
  const reason: string[] = [];
  const waterNote = water.status === "SU_ACIGI"
    ? `Su açığı ${fmt(-water.currentBalance)} mm/sezon: sulama gerekir`
    : water.status === "SU_FAZLASI" ? "Yağış ihtiyacı karşılıyor" : "Su dengesi dengeli";

  if (localTon >= MIN_LOCAL_TON) {
    const high = localShare >= 1 || localTon >= 1000;
    reason.push(`İlde yılda ort. ${fmt(localTon)} ton üretiliyor (Türkiye'nin %${localShare.toFixed(1)}'i, TÜİK)`);
    reason.push(waterNote);
    if (risk2050) reason.push("2050 iklim projeksiyonunda koşullar zorlaşıyor");
    // High: 70-98, rising with the province's share of national output (log scale: 1% ≈ 75, 10% ≈ 87, 50% ≈ 98).
    const score = high ? 70 + 28 * Math.min(1, Math.log10(1 + localShare) / Math.log10(51)) : 55 + Math.min(14, Math.log10(localTon) * 3);
    return { status: "YESIL", suitabilityLevel: high ? "YUKSEK" : "ORTA", score: Math.round(score - (risk2050 ? 5 : 0)), reason, risk2050 };
  }
  if (limitsNow.length) {
    return { status: "KIRMIZI", suitabilityLevel: "DUSUK", score: Math.max(5, 25 - limitsNow.length * 8), reason: [...limitsNow, "İlde kayda değer üretim yok (TÜİK)"], risk2050: false };
  }
  // Climate fits but nobody grows it yet: a new opportunity, never "high" without local evidence.
  reason.push("İklim koşulları uygun; ilde henüz kayda değer üretim yok");
  reason.push(waterNote);
  if (risk2050) reason.push("2050 iklim projeksiyonunda koşullar zorlaşıyor");
  const waterAdj = water.status === "SU_ACIGI" ? (-water.currentBalance > crop.waterNeed * 0.6 ? -10 : -4) : 4;
  return { status: "YESIL", suitabilityLevel: "ORTA", score: Math.round(52 + waterAdj - (risk2050 ? 5 : 0)), reason, risk2050 };
}
