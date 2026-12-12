// Province profile: every catalogue product classified for one province, plus the top 4.
// Pure functions over JSON data: adding a crop (catalog.json) or a province (provinces.json/agri.json) needs no code.
import type { CatalogCrop } from "../data/catalog";
import type { ClimateSummary } from "../engine/engine";
import { regimeOf, type AgriData } from "../engine/planting";
import { seasonality, type Seasonality } from "./calendar";
import { classify, type SuitabilityResult } from "./suitability";
import { computeWaterBalance, type WaterBalance } from "./water";

export interface ProductSuitability extends SuitabilityResult {
  crop: CatalogCrop;
  waterBalance: WaterBalance;
  calendar: Seasonality;
  localTon: number;
  localShare: number;
}

export interface ProvinceProfile {
  ilId: string; // province name, the key used by agri.json and provinces.json
  regime: ReturnType<typeof regimeOf>;
  top4Products: string[]; // catalogue keys
  productSuitabilityMap: Record<string, ProductSuitability>;
  green: string[]; // YESIL keys, best first
  red: string[]; // KIRMIZI keys
}

export function buildProvinceProfile(data: AgriData, ilId: string, climate: { now: ClimateSummary; y2050: ClimateSummary }): ProvinceProfile {
  const regime = regimeOf(climate.now);
  const mine = data.provinces[ilId] ?? {};
  const map: Record<string, ProductSuitability> = {};
  for (const crop of data.catalog) {
    const localTon = crop.tuik.reduce((s, c) => s + (mine[c] ?? 0), 0);
    const total = crop.tuik.reduce((s, c) => s + (data.crops[c]?.total ?? 0), 0);
    const localShare = total ? (localTon / total) * 100 : 0;
    const calendar = seasonality(crop, regime);
    // Crops with no window in this regime still need a season for the water estimate: use the mild one.
    const months = calendar.plantingMonths.length ? calendar.plantingMonths : crop.windows["ılıman"];
    const waterBalance = computeWaterBalance({ annualPrecip: climate.now.annualPrecip, waterNeed: crop.waterNeed, plantingMonths: months, method: crop.method });
    const s = classify({ crop, regime, now: climate.now, y2050: climate.y2050, localTon, localShare, water: waterBalance });
    map[crop.key] = { ...s, crop, waterBalance, calendar, localTon, localShare };
  }
  const byScore = (keys: string[]) => keys.sort((a, b) => map[b].score - map[a].score || map[b].localTon - map[a].localTon);
  const green = byScore(Object.keys(map).filter((k) => map[k].status === "YESIL"));
  const red = byScore(Object.keys(map).filter((k) => map[k].status === "KIRMIZI"));
  return { ilId, regime, top4Products: green.slice(0, 4), productSuitabilityMap: map, green, red };
}

// Selection state: a new province resets the product to its best match, so every panel updates together.
export interface SelectionState { province: string | null; product: string | null }
export type SelectionAction = { type: "province"; province: string | null; profile: ProvinceProfile | null } | { type: "product"; product: string };

export function selectionReducer(state: SelectionState, action: SelectionAction): SelectionState {
  if (action.type === "province") return { province: action.province, product: action.profile?.top4Products[0] ?? null };
  return { ...state, product: action.product };
}
