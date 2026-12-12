// Sowing / planting / harvest calendar helpers.
import type { CatalogCrop, Regime } from "../data/catalog";

export const MONTH_NAMES = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
export const MONTH_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

export type PlantingType = "Ekim" | "Dikim";

export interface Seasonality {
  plantingPeriod: string[]; // month names
  harvestPeriod: string[];
  type: PlantingType;
  plantingMonths: number[]; // 1-12
  harvestMonths: number[];
}

export interface TimelineCell { month: number; short: string; plant: boolean; harvest: boolean }

export const monthName = (m: number) => {
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new Error(`invalid month ${m}`);
  return MONTH_NAMES[m - 1];
};

// Seeds and tubers are sown (ekim); seedlings and saplings are planted (dikim).
export const plantingType = (method: CatalogCrop["method"]): PlantingType => (method === "fide" || method === "fidan" ? "Dikim" : "Ekim");

// Months in season order, so Kasım–Şubat reads Kasım, Aralık, Ocak, Şubat rather than Ocak, Şubat, Kasım, Aralık.
export function seasonOrder(months: number[]): number[] {
  const set = [...new Set(months)].sort((a, b) => a - b);
  if (set.length < 2 || set.length === 12) return set;
  // start right after the largest gap in the circular year
  let start = 0, gap = -1;
  set.forEach((m, i) => {
    const next = set[(i + 1) % set.length] + (i === set.length - 1 ? 12 : 0);
    if (next - m > gap) { gap = next - m; start = (i + 1) % set.length; }
  });
  return [...set.slice(start), ...set.slice(0, start)];
}

export function seasonality(crop: CatalogCrop, regime: Regime): Seasonality {
  const plantingMonths = seasonOrder(crop.windows[regime]);
  const harvestMonths = seasonOrder(crop.harvest[regime]);
  return { plantingPeriod: plantingMonths.map(monthName), harvestPeriod: harvestMonths.map(monthName), type: plantingType(crop.method), plantingMonths, harvestMonths };
}

// 12 cells, index 0 = Ocak.
export function timeline(s: Pick<Seasonality, "plantingMonths" | "harvestMonths">): TimelineCell[] {
  return MONTH_SHORT.map((short, i) => ({ month: i + 1, short, plant: s.plantingMonths.includes(i + 1), harvest: s.harvestMonths.includes(i + 1) }));
}

// "Kasım – Şubat" style summary; split periods stay split ("Mart – Nisan, Ağustos"), all 12 months read "Yıl boyu".
export function periodLabel(names: string[]): string {
  if (names.length === 0) return "—";
  if (names.length === 12) return "Yıl boyu";
  const idx = names.map((n) => MONTH_NAMES.indexOf(n));
  const runs: number[][] = [];
  for (const m of idx) {
    const last = runs[runs.length - 1];
    if (last && (last[last.length - 1] + 1) % 12 === m) last.push(m);
    else runs.push([m]);
  }
  return runs.map((r) => (r.length === 1 ? MONTH_NAMES[r[0]] : `${MONTH_NAMES[r[0]]} – ${MONTH_NAMES[r[r.length - 1]]}`)).join(", ");
}
