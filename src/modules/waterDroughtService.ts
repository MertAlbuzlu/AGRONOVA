// Drought and water analysis for a province, lower-water alternatives and the sustainability KPIs. Pure functions.
// Drought uses the UNEP aridity index (precipitation / reference evapotranspiration ET₀). ET₀ comes from NASA POWER
// (Hargreaves, computed in scripts/prepare-data.mjs); when it is missing a flagged linear estimate is used.
import { RULES } from "../config/agriRules";
import type { ClimateSummary } from "../engine/engine";
import type { ProvinceProfile } from "../domain/profile";
import { ablative, dative } from "./tr";
import type { IrrigationAnalysis } from "./irrigationAnalysisService";

export type DroughtRiskLevel = "DUSUK" | "ORTA" | "YUKSEK" | "KRITIK";
export const DROUGHT_LABEL: Record<DroughtRiskLevel, string> = { DUSUK: "Düşük", ORTA: "Orta", YUKSEK: "Yüksek", KRITIK: "Kritik" };
const ORDER: DroughtRiskLevel[] = ["DUSUK", "ORTA", "YUKSEK", "KRITIK"];

export interface DroughtAnalysis {
  annualPrecip: number; // mm/yr
  annualEt0: number; // mm/yr
  et0Estimated: boolean; // true: ET₀ not in the data, estimated from temperature
  aridityIndex: number; // P / ET₀
  waterBalance: number; // P − ET₀, mm/yr (climatic water balance)
  droughtRiskLevel: DroughtRiskLevel;
  score: number; // 0-100 drought pressure (100 = most arid)
  basis: string[];
}

export function analyzeDrought(c: ClimateSummary): DroughtAnalysis {
  const r = RULES.drought;
  const et0Estimated = c.annualEt0 == null || !(c.annualEt0 > 0);
  const annualEt0 = Math.round(et0Estimated ? r.et0FallbackBase + r.et0FallbackPerC * c.meanTemp : c.annualEt0!);
  const ai = c.annualPrecip / annualEt0;
  let level: DroughtRiskLevel = ai < r.aridity.kritik ? "KRITIK" : ai < r.aridity.yuksek ? "YUKSEK" : ai < r.aridity.orta ? "ORTA" : "DUSUK";
  const hot = c.hotDays >= r.hotDaysBumpAt;
  if (hot) level = ORDER[Math.min(3, ORDER.indexOf(level) + 1)];
  const score = Math.round(Math.max(0, Math.min(100, (1 - ai / (r.aridity.orta * 1.5)) * 100 + (hot ? 10 : 0))));
  return {
    annualPrecip: Math.round(c.annualPrecip), annualEt0, et0Estimated, aridityIndex: Math.round(ai * 100) / 100,
    waterBalance: Math.round(c.annualPrecip - annualEt0), droughtRiskLevel: level, score,
    basis: [
      `Yıllık yağış ${Math.round(c.annualPrecip)} mm (NASA POWER)`,
      `Yıllık buharlaşma ihtiyacı (ET₀) ${annualEt0} mm ${et0Estimated ? "(tahmini: sıcaklıktan)" : "(NASA POWER, Hargreaves)"}`,
      `Kuraklık indeksi P/ET₀ = ${(Math.round(ai * 100) / 100).toLocaleString("tr-TR")} (UNEP sınıflaması)`,
      ...(hot ? [`Yılda ${c.hotDays} gün 35 °C üstü: risk bir kademe artırıldı`] : []),
    ],
  };
}

export interface WaterAlternative { key: string; name: string; needMm: number; savingPct: number; score: number; sameGroup: boolean }
export interface AlternativesResult {
  triggered: boolean; // drought ≥ ORTA or the crop's need exceeds what rain gives
  why: string | null;
  selected: { key: string; name: string; needMm: number; effectiveRainMm: number; deficitMm: number } | null;
  alternatives: WaterAlternative[];
  message: string | null;
}

/** Crops that grow in the province and need clearly less water than the selected one. Saving = need difference (FAO seasonal crop water use). */
export function lowerWaterAlternatives(profile: ProvinceProfile | null, cropKey: string | null, drought: DroughtAnalysis | null): AlternativesResult {
  const p = profile && cropKey ? profile.productSuitabilityMap[cropKey] : null;
  if (!profile || !p) return { triggered: false, why: null, selected: null, alternatives: [], message: null };
  const need = p.waterBalance.requirement;
  const deficit = Math.max(0, -p.waterBalance.currentBalance);
  const selected = { key: cropKey!, name: p.crop.name, needMm: need, effectiveRainMm: p.waterBalance.effectiveRain, deficitMm: deficit };
  const droughtHigh = drought != null && ORDER.indexOf(drought.droughtRiskLevel) >= ORDER.indexOf("ORTA");
  const exceeds = p.waterBalance.status === "SU_ACIGI";
  const triggered = droughtHigh || exceeds;
  const why = !triggered ? null : [droughtHigh ? `kuraklık riski ${DROUGHT_LABEL[drought!.droughtRiskLevel].toLowerCase()}` : null, exceeds ? `${p.crop.name} için sezonda ${deficit} mm su açığı var` : null].filter(Boolean).join(", ");
  const alternatives = !triggered ? [] : profile.green
    .filter((k) => k !== cropKey)
    .map((k) => profile.productSuitabilityMap[k])
    .map((a) => ({ key: a.crop.key, name: a.crop.name, needMm: a.waterBalance.requirement, savingPct: Math.round((1 - a.waterBalance.requirement / need) * 100), score: a.score, sameGroup: a.crop.group === p.crop.group }))
    .filter((a) => a.savingPct >= RULES.drought.altMinSavingPct)
    .sort((a, b) => Number(b.sameGroup) - Number(a.sameGroup) || b.score - a.score || b.savingPct - a.savingPct)
    .slice(0, RULES.drought.altMax);
  const best = alternatives[0];
  const message = best
    ? `Seçilen bölgede su kaynaklarının verimli kullanılması açısından ${best.name}, ${dative(p.crop.name)} kıyasla daha düşük su ihtiyacı (${best.needMm} mm'ye karşı ${need} mm/sezon) nedeniyle alternatif olarak değerlendirilebilir. Tahmini su tasarrufu: %${best.savingPct}.`
    : triggered ? `Bu ilde ${ablative(p.crop.name)} belirgin şekilde daha az su isteyen ve yetişen bir ürün bulunamadı.` : null;
  return { triggered, why, selected, alternatives, message };
}

export interface Kpi { value: number | null; display: string; label: string; note: string; estimated: boolean }
export interface SustainabilityKpis { waterSaving: Kpi; resilience: Kpi; irrigation: Kpi }

/** Three headline numbers for the KPI strip. `resilience` is the comparison service's climate-resilience score of the selected crop.
 *  The irrigation KPI shows the irrigation card's own result (recommended method vs salma, m³/da), so both always agree. */
export function sustainabilityKpis(alt: AlternativesResult, resilience: number | null, irr: IrrigationAnalysis | null = null): SustainabilityKpis {
  const best = alt.alternatives[0];
  const k = RULES.kpi;
  const deficit = alt.selected?.deficitMm ?? null;
  // m³/da (1 mm over 1 dekar = 1 m³), the unit used everywhere in the app
  const flood = deficit == null ? null : Math.round(deficit / k.floodEfficiency);
  const drip = deficit == null ? null : Math.round(deficit / k.dripEfficiency);
  const rec = irr?.recommended ? irr.methods.find((m) => m.method === irr.recommended)! : null;
  const ref = irr?.methods.find((m) => m.method === "salma");
  return {
    waterSaving: best
      ? { value: best.savingPct, display: `%${best.savingPct}`, label: "Ürün değişimiyle tasarruf", note: `${alt.selected!.name} yerine ${best.name}`, estimated: true }
      : { value: alt.selected ? 0 : null, display: alt.selected ? "%0" : "—", label: "Ürün değişimiyle tasarruf", note: alt.selected ? (alt.triggered ? "Daha az su isteyen uygun ürün yok" : "Su baskısı yok, değişiklik gerekmez") : "Ürün seçin", estimated: true },
    resilience: { value: resilience, display: resilience == null ? "—" : `${resilience}/100`, label: "İklim dayanıklılık skoru", note: alt.selected ? alt.selected.name : "Ürün seçin", estimated: true },
    irrigation: deficit == null
      ? { value: null, display: "—", label: "Sulama yöntemiyle tasarruf", note: "Ürün seçin", estimated: true }
      : deficit === 0 || irr?.netIrrigationMm === 0
        ? { value: 0, display: "Gerekmez", label: "Sulama yöntemiyle tasarruf", note: "Yağış sezon ihtiyacını karşılıyor", estimated: true }
        : rec && ref
          ? { value: ref.waterM3Da - rec.waterM3Da, display: `${(ref.waterM3Da - rec.waterM3Da).toLocaleString("tr-TR")} m³/da`, label: "Sulama yöntemiyle tasarruf", note: `${rec.label}, salmaya göre %${rec.savingPct}`, estimated: true }
          : { value: flood! - drip!, display: `${(flood! - drip!).toLocaleString("tr-TR")} m³/da`, label: "Sulama yöntemiyle tasarruf", note: `Damla sulama, salmaya göre %${Math.round((1 - drip! / flood!) * 100)}`, estimated: true },
  };
}

/** Türkiye-wide view of the 81 provinces: drought levels today and the 2050 change (precipitation, hot days). */
export function nationalOverview(list: { name: string; climate: { now: ClimateSummary; y2050: ClimateSummary } | null }[]) {
  const rows = list.filter((p) => p.climate).map((p) => {
    const n = p.climate!.now, f = p.climate!.y2050, d = analyzeDrought(n);
    const d50 = analyzeDrought(f);
    return { name: p.name, level: d.droughtRiskLevel, level2050: d50.droughtRiskLevel, deficitNow: n.annualPrecip < d.annualEt0, deficit2050: f.annualPrecip < d50.annualEt0, aridity: d.aridityIndex, precipChangePct: n.annualPrecip > 0 ? Math.round((f.annualPrecip / n.annualPrecip - 1) * 100) : 0, hotDaysChange: f.hotDays - n.hotDays };
  });
  const counts = Object.fromEntries(ORDER.map((l) => [l, rows.filter((r) => r.level === l).length])) as Record<DroughtRiskLevel, number>;
  const counts2050 = Object.fromEntries(ORDER.map((l) => [l, rows.filter((r) => r.level2050 === l).length])) as Record<DroughtRiskLevel, number>;
  const deficit = { now: rows.filter((r) => r.deficitNow).length, y2050: rows.filter((r) => r.deficit2050).length };
  const newCritical = rows.filter((r) => r.level !== "KRITIK" && r.level2050 === "KRITIK").map((r) => r.name);
  const top = <T,>(xs: T[], by: (x: T) => number) => [...xs].sort((a, b) => by(a) - by(b)).slice(0, 5);
  return { provinces: rows.length, counts, counts2050, deficit, newCritical, driest: top(rows, (r) => r.aridity), precipDrop: top(rows, (r) => r.precipChangePct), hotRise: top(rows, (r) => -r.hotDaysChange) };
}
