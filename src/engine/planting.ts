// "What grows here and what can I plant now?" — joins real TÜİK production, the planting calendar,
// national self-sufficiency (import gap) and the province climate.
import type { CatalogCrop, CropGroup, Regime } from "../data/catalog";
import type { ClimateSummary } from "./engine";

export interface AgriData {
  source: { production: string; balance: string; retrieved: string };
  crops: Record<string, { name: string; total: number }>;
  balance: Record<string, { name: string; self: Record<string, number>; imp: Record<string, number> }>;
  provinces: Record<string, Record<string, number>>;
  catalog: CatalogCrop[]; // public/data/catalog.json, attached by loadAgri
  groups: CropGroup[];
}

export const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

// Winter regime from frost days at the provincial capital.
export function regimeOf(c: ClimateSummary): Regime {
  if (c.frostDays <= 40) return "ılıman";
  if (c.frostDays <= 90) return "orta";
  return "sert";
}

const avg = (o: Record<string, number> | undefined) => {
  const v = Object.values(o ?? {});
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export function selfSufficiency(data: AgriData, crop: CatalogCrop) {
  const b = crop.balance ? data.balance[crop.balance] : undefined;
  return b ? { percent: avg(b.self), importTon: avg(b.imp) } : null;
}

export interface LocalCrop { code: string; name: string; ton: number; share: number; rank: number }

// Real production in the province, with its share of Türkiye and national rank.
export function localProduction(data: AgriData, province: string): LocalCrop[] {
  const mine = data.provinces[province] ?? {};
  return Object.entries(mine).map(([code, ton]) => {
    const all = Object.values(data.provinces).map((p) => p[code] ?? 0).sort((a, b) => b - a);
    return { code, name: data.crops[code].name, ton, share: (ton / data.crops[code].total) * 100, rank: all.indexOf(ton) + 1 };
  });
}

// Derived products (cotton seed / lint, seed crops) duplicate the main crop.
const DERIVED = /^(01.11.84|01.16.11.00.02|01.19.31|01.13.72)/;

// Signature crops: large national share first, so Giresun shows hazelnut before fodder grass.
export function specialties(data: AgriData, province: string, n = 6): LocalCrop[] {
  return localProduction(data, province)
    .filter((c) => c.ton >= 100 && !DERIVED.test(c.code))
    .sort((a, b) => b.share * Math.log10(b.ton) - a.share * Math.log10(a.ton))
    .slice(0, n);
}

// Largest crops by tonnage (fodder excluded: it dominates tonnage everywhere).
export function topByTon(data: AgriData, province: string, n = 6): LocalCrop[] {
  return localProduction(data, province)
    .filter((c) => !DERIVED.test(c.code) && !c.code.startsWith("01.19"))
    .sort((a, b) => b.ton - a.ton)
    .slice(0, n);
}

// Province share (%) of national production for an engine crop id (data/crops.ts), via the catalogue.
export function localShare(data: AgriData, province: string, engineId: string): number {
  const c = data.catalog.find((x) => x.engineId === engineId);
  if (!c) return 0;
  const mine = data.provinces[province] ?? {};
  const ton = c.tuik.reduce((s, k) => s + (mine[k] ?? 0), 0);
  const total = c.tuik.reduce((s, k) => s + (data.crops[k]?.total ?? 0), 0);
  return ton < 50 || !total ? 0 : Math.max(0.01, (ton / total) * 100);
}

export interface Recommendation {
  crop: CatalogCrop;
  when: "şimdi" | "yakında";
  month: number; // first suitable month (1-12)
  score: number;
  localTon: number;
  localShare: number;
  selfPercent: number | null;
  importTon: number | null;
  reasons: string[];
  tags: ("ilde yaygın" | "ithalatı azaltır" | "yeni fırsat" | "2050'de riskli")[];
}

const fmt = (n: number) => Math.round(n).toLocaleString("tr-TR");

export function recommend(data: AgriData, province: string, now: ClimateSummary, y2050: ClimateSummary, month: number): Recommendation[] {
  const regime = regimeOf(now);
  const mine = data.provinces[province] ?? {};
  const out: Recommendation[] = [];
  for (const crop of data.catalog) {
    const window = crop.windows[regime];
    const ahead = [0, 1, 2, 3].map((d) => ((month - 1 + d) % 12) + 1).find((m) => window.includes(m));
    if (ahead === undefined) continue;
    const localTon = crop.tuik.reduce((s, c) => s + (mine[c] ?? 0), 0);
    const total = crop.tuik.reduce((s, c) => s + (data.crops[c]?.total ?? 0), 0);
    const localShare = total ? (localTon / total) * 100 : 0;
    // Climate gate: real local production overrides the model; otherwise winter survival and heat sum must fit.
    const climateOk = (c: ClimateSummary) => c.absMin >= crop.absMinTol && c.gdd10 >= crop.gddMin * 0.9;
    if (localTon < 50 && !climateOk(now)) continue;
    const ss = selfSufficiency(data, crop);
    const reasons: string[] = [];
    const tags: Recommendation["tags"] = [];
    let score = 0;

    if (localTon >= 50) {
      score += localShare >= 5 ? 40 : localShare >= 1 ? 30 : 20;
      reasons.push(`İlde yılda ort. ${fmt(localTon)} ton üretiliyor (Türkiye'nin %${localShare.toFixed(1)}'i)`);
      if (localShare >= 1) tags.push("ilde yaygın");
    } else {
      reasons.push("İlde henüz kayda değer üretim yok; iklim koşulları uygun");
      tags.push("yeni fırsat");
    }
    if (ss?.percent != null && ss.percent < 100) {
      score += Math.min(30, (100 - ss.percent) * 0.6);
      reasons.push(`Türkiye ihtiyacının %${ss.percent.toFixed(0)}'ini üretiyor, yılda ort. ${fmt(ss.importTon ?? 0)} ton ithal ediliyor`);
      tags.push("ithalatı azaltır");
    }
    if (!climateOk(y2050) && localTon < 50) continue;
    // Risk = fits today's climate but not 2050's, or vegetables facing many more 35 °C+ days.
    if ((climateOk(now) && !climateOk(y2050)) || (crop.group === "sebze" && y2050.hotDays > now.hotDays + 25)) {
      tags.push("2050'de riskli");
      score -= 5;
    }
    const when = ahead === month ? "şimdi" : "yakında";
    score += when === "şimdi" ? 20 : 10;
    reasons.push(`${regime} kışlı bölge takvimi: ${window.map((m) => MONTHS[m - 1]).join(", ")} (${crop.method})`);
    if (crop.note) reasons.push(crop.note);
    out.push({ crop, when, month: ahead, score: Math.round(score), localTon, localShare, selfPercent: ss?.percent ?? null, importTon: ss?.importTon ?? null, reasons, tags });
  }
  return out.sort((a, b) => b.score - a.score);
}
