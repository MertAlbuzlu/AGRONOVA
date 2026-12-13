// Seasonal water balance of a crop in a province: effective rain over the growing season vs crop water need.
import type { Method } from "../data/catalog";

export type WaterStatus = "DENGELI" | "SU_ACIGI" | "SU_FAZLASI";

export interface WaterBalance {
  currentBalance: number; // mm/season, effective rain minus requirement
  status: WaterStatus;
  requirement: number; // mm/season
  effectiveRain: number; // mm/season
  irrigationM3PerHa: number; // gross drip irrigation to close the gap
  regulationTips: string[];
}

export interface WaterInput {
  annualPrecip: number; // mm/yr at the provincial capital
  waterNeed: number; // mm/season
  plantingMonths: number[];
  method: Method;
}

export const BALANCE_BAND = 100; // mm: within ±100 counts as balanced
const DRIP_EFFICIENCY = 0.9;

// Share of annual rain that falls in the growing season (Mediterranean climate: wet winters, dry summers).
// shortcut: fixed seasonal shares; swap in monthly precipitation when field-level data is available.
export function seasonalRainShare(method: Method, plantingMonths: number[]): number {
  if (method === "fidan") return 0.6; // perennials draw on winter-recharged soil water
  const winterSown = plantingMonths.filter((m) => m >= 9 || m <= 1).length;
  return winterSown > plantingMonths.length / 2 ? 0.7 : 0.25;
}

export function computeWaterBalance({ annualPrecip, waterNeed, plantingMonths, method }: WaterInput): WaterBalance {
  if (annualPrecip < 0 || waterNeed <= 0) throw new Error("invalid water input");
  const effectiveRain = Math.round(annualPrecip * seasonalRainShare(method, plantingMonths) * 0.8);
  const currentBalance = effectiveRain - waterNeed;
  const status: WaterStatus = currentBalance > BALANCE_BAND ? "SU_FAZLASI" : currentBalance >= -BALANCE_BAND ? "DENGELI" : "SU_ACIGI";
  const deficit = Math.max(0, -currentBalance);
  const irrigationM3PerHa = Math.round((deficit * 10) / DRIP_EFFICIENCY);
  const tips: string[] = [];
  if (status === "SU_ACIGI") {
    tips.push(`Sezonda yaklaşık ${Math.round(irrigationM3PerHa / 10).toLocaleString("tr-TR")} m³/dekar damla sulama gerekir (salma sulamada bunun yaklaşık iki katı).`);
    tips.push("Sulamayı sabah erken veya akşam yapın, buharlaşma kaybını azaltın.");
    tips.push("Malçlama ve organik madde ile topraktaki nemi koruyun.");
    if (deficit > waterNeed * 0.6) tips.push("Açık çok büyük: sulama altyapısı yoksa kuraklığa dayanıklı ürün/çeşit tercih edin.");
  } else if (status === "SU_FAZLASI") {
    tips.push("Yağış ihtiyacı karşılıyor; sulama gerekmeyebilir.");
    tips.push("Fazla suya karşı drenaj kanalı açın, su göllenmesini önleyin.");
    tips.push("Yoğun yağış sonrası mantar hastalıklarına karşı bitkileri izleyin.");
  } else {
    tips.push("Yağış ihtiyaca yakın; kurak dönemlerde destek sulaması yeterli.");
    tips.push("Toprak nemini AGRI BRAIN'in 16 günlük su dengesiyle takip edin.");
  }
  return { currentBalance, status, requirement: waterNeed, effectiveRain, irrigationM3PerHa, regulationTips: tips };
}

export const WATER_LABEL: Record<WaterStatus, string> = { DENGELI: "Dengeli", SU_ACIGI: "Su açığı", SU_FAZLASI: "Su fazlası" };
