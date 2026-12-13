// Map colouring: pure functions from data to province colours and legends, independent of Leaflet and React.
import type { AgriData } from "../engine/planting";
import type { ProvinceProfile } from "../domain/profile";
import type { Current, Province } from "../services/live";

export type WeatherLayerId = "temp" | "feels" | "humidity" | "water";
export type LayerId = WeatherLayerId | "urun";
export interface ProductSelection { kind: "group" | "crop"; key: string }
export interface Legend { title: string; colors: string[]; left: string; right: string; note?: string }

export const NO_DATA = "#9aa0a6";

// High-contrast diverging / sequential palettes (ColorBrewer), readable over satellite imagery.
export const WEATHER: Record<WeatherLayerId, { label: string; unit: string; min: number; max: number; colors: string[]; info: string; value: (p: Province, c?: Current) => number | null }> = {
  temp: { label: "Anlık sıcaklık", unit: "°C", min: -15, max: 35, colors: ["#053061", "#2166ac", "#4393c3", "#92c5de", "#f7f7f7", "#f4a582", "#d6604d", "#b2182b", "#67001f"], info: "İl merkezinde şu anki hava sıcaklığı.", value: (_, c) => c?.temp ?? null },
  feels: { label: "Hissedilen", unit: "°C", min: -20, max: 38, colors: ["#053061", "#2166ac", "#4393c3", "#92c5de", "#f7f7f7", "#f4a582", "#d6604d", "#b2182b", "#67001f"], info: "Rüzgâr ve nemle birlikte vücudun hissettiği sıcaklık.", value: (_, c) => c?.feels ?? null },
  humidity: { label: "Nem", unit: "%", min: 20, max: 100, colors: ["#8c2d04", "#ec7014", "#fec44f", "#c7e9b4", "#41b6c4", "#225ea8", "#081d58"], info: "Havadaki nem oranı. Yüksek nem mantar hastalığı riskini artırır.", value: (_, c) => c?.humidity ?? null },
  water: { label: "Su dengesi", unit: "mm/yıl", min: -900, max: 900, colors: ["#7f3b08", "#b35806", "#e08214", "#fdb863", "#f7f7f7", "#80cdc1", "#35978f", "#01665e", "#003c30"], info: "Yıllık yağış eksi buharlaşma. Kahverengi = su açığı, yeşil = su fazlası.", value: (p) => (p.climate?.now.annualEt0 == null ? null : p.climate.now.annualPrecip - p.climate.now.annualEt0) },
};

export const GROUP_COLORS = ["#b2182b", "#e34a33", "#fc8d59", "#fee08b", "#d9ef8b", "#91cf60", "#1a9850", "#006837"]; // az → çok üretim
export const CROP_COLORS = ["#e3f2fd", "#bbdefb", "#90caf9", "#5aa7e6", "#2b7bc4", "#14569b", "#08306b"]; // buz mavisi → koyu mavi

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function scale(colors: string[], t: number): string {
  const x = Math.min(1, Math.max(0, t)) * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(x)), f = x - i;
  const a = hex(colors[i]), b = hex(colors[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(",")})`;
}

export const weatherColor = (id: WeatherLayerId, v: number | null) => (v == null || !Number.isFinite(v) ? NO_DATA : scale(WEATHER[id].colors, (v - WEATHER[id].min) / (WEATHER[id].max - WEATHER[id].min)));

// Province share (%) of national production for a crop group (sum of its crops' TÜİK codes).
export function groupShares(data: AgriData, groupKey: string): Record<string, number> {
  const group = data.groups.find((g) => g.key === groupKey);
  if (!group) throw new Error(`unknown group ${groupKey}`);
  const codes = data.catalog.filter((c) => group.crops.includes(c.key)).flatMap((c) => c.tuik);
  const total = codes.reduce((s, c) => s + (data.crops[c]?.total ?? 0), 0);
  return Object.fromEntries(Object.entries(data.provinces).map(([p, m]) => [p, total ? (codes.reduce((s, c) => s + (m[c] ?? 0), 0) / total) * 100 : 0]));
}

// Log scale so the many small producers are still distinguishable from zero; 0 → red, top producer → green.
export const shareToT = (share: number, max: number) => (max <= 0 ? 0 : Math.log10(1 + share) / Math.log10(1 + max));

// Growable provinces for one crop: score of YESIL provinces → blue scale; KIRMIZI (cannot grow) → grey.
// The scale is stretched over this crop's own score range so neighbouring provinces stay distinguishable.
export function cropColor(profile: ProvinceProfile | undefined, cropKey: string, range: [number, number]): string {
  const p = profile?.productSuitabilityMap[cropKey];
  if (!p || p.status === "KIRMIZI") return NO_DATA;
  const [lo, hi] = range;
  return scale(CROP_COLORS, hi > lo ? (p.score - lo) / (hi - lo) : 1);
}

export function cropScoreRange(profiles: Record<string, ProvinceProfile>, cropKey: string): [number, number] {
  const s = Object.values(profiles).map((p) => p.productSuitabilityMap[cropKey]).filter((x) => x && x.status === "YESIL").map((x) => x.score);
  return s.length ? [Math.min(...s), Math.max(...s)] : [0, 1];
}

export function legendFor(layer: LayerId, sel: ProductSelection | null, data: AgriData | null): Legend {
  if (layer !== "urun") {
    const w = WEATHER[layer];
    return { title: w.label, colors: w.colors, left: `${w.min} ${w.unit}`, right: `${w.max} ${w.unit}` };
  }
  if (!sel || !data) return { title: "Ürün seçin", colors: [NO_DATA, NO_DATA], left: "", right: "" };
  if (sel.kind === "group") {
    const g = data.groups.find((x) => x.key === sel.key)!;
    return { title: `${g.name}: Türkiye üretimindeki pay`, colors: GROUP_COLORS, left: "Az", right: "Çok", note: "TÜİK 2023–2024" };
  }
  const c = data.catalog.find((x) => x.key === sel.key)!;
  return { title: `${c.name}: yetiştirilebilirlik`, colors: CROP_COLORS, left: "Düşük", right: "Yüksek", note: "Gri: yetişmez" };
}
