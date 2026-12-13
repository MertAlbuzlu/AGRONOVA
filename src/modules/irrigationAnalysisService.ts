// Irrigation method comparison for the selected crop and province: seasonal water use, efficiency,
// estimated yield (FAO-33 water–yield response) and savings against classic surface irrigation. Pure functions.
// 1 mm of water over 1 dekar = 1 m³, so mm/season and m³/da are the same number.
import { RULES } from "../config/agriRules";
import { cropById } from "../data/crops";
import type { Soil } from "../engine/engine";
import type { ProductSuitability } from "../domain/profile";
import type { DroughtAnalysis } from "./waterDroughtService";

export type IrrigationMethod = keyof typeof RULES.irrigation.methods;
export const IRRIGATION_METHODS = Object.keys(RULES.irrigation.methods) as IrrigationMethod[];
export const methodLabel = (m: IrrigationMethod) => RULES.irrigation.methods[m].label;

export interface MethodResult {
  method: IrrigationMethod; label: string;
  suitable: boolean; suitabilityNote: string;
  efficiencyPct: number;
  waterM3Da: number; // gross seasonal irrigation, m³/da (= mm/season)
  savingPct: number; // vs the reference method (salma)
  yieldKgDa: number | null; // null: no yield model for this crop
  pros: readonly string[]; cons: readonly string[]; fits: string;
}
export interface IrrigationAnalysis {
  province: string; crop: string;
  needMm: number; effectiveRainMm: number; netIrrigationMm: number;
  rainfedYieldKgDa: number | null;
  methods: MethodResult[];
  bestYield: IrrigationMethod[]; // empty: every suitable method gives the same yield, or no yield model
  leastWater: IrrigationMethod | null;
  recommended: IrrigationMethod | null;
  recommendationReason: string;
  yieldAvailable: boolean;
  confidence: "Orta" | "Düşük";
  realData: string[]; // measured / official inputs
  estimates: string[]; // assumptions and model values
  missing: string[];
  caveat: string;
  summary: string;
}

const pct = (x: number) => Math.round(x * 100);
const round = (x: number) => Math.round(x);

function suitability(p: ProductSuitability, m: IrrigationMethod): { ok: boolean; note: string } {
  const r = RULES.irrigation, key = p.crop.key, tree = p.crop.method === "fidan";
  if ((r.floodOnlyCrops as readonly string[]).includes(key)) return m === "salma" ? { ok: true, note: "Çeltik göllendirerek sulanır" } : { ok: false, note: "Çeltik yalnızca göllendirme (salma) ile yetiştirilir" };
  if ((m === "damla" || m === "yeraltiDamla") && (r.closeSownCrops as readonly string[]).includes(key)) return { ok: false, note: "Sık ekilen üründe damla hattı pratik ve ekonomik değil" };
  if (m === "miniYagmurlama" && !tree) return { ok: false, note: "Ağaç/bahçe sulaması için tasarlanmıştır" };
  return { ok: true, note: "Uygun" };
}

export interface IrrigationInput { province: string; crop: ProductSuitability | null; drought: DroughtAnalysis | null; soil: Soil | null }

export function analyzeIrrigation({ province, crop: p, drought, soil }: IrrigationInput): IrrigationAnalysis | null {
  if (!p) return null;
  const r = RULES.irrigation;
  const need = p.waterBalance.requirement, rain = p.waterBalance.effectiveRain;
  const nir = Math.max(0, need - rain);
  const engine = p.crop.engineId ? cropById(p.crop.engineId) : null;
  const realSoil = soil && !soil.source.startsWith("varsayılan") ? soil : null;
  const sandy = realSoil?.texture === "kumlu";
  // FAO-33: 1 − Ya/Ym = ky (1 − ETa/ETm). ETa/ETm ≈ share of the need covered by rain plus the evenly delivered irrigation.
  const yieldAt = (coverage: number) => (engine ? round(engine.typicalYield * 100 * Math.max(0, Math.min(1, 1 - engine.ky * (1 - coverage)))) : null);
  const effOf = (m: IrrigationMethod) => r.methods[m].efficiency - (m === "salma" && sandy ? r.sandySalmaEfficiencyDrop : 0);
  const refWater = nir / effOf(r.reference);

  const methods: MethodResult[] = IRRIGATION_METHODS.map((m) => {
    const c = r.methods[m], s = suitability(p, m);
    const water = round(nir / effOf(m));
    const coverage = need > 0 ? Math.min(1, (rain + nir * c.uniformity) / need) : 1;
    return {
      method: m, label: c.label, suitable: s.ok, suitabilityNote: s.note, efficiencyPct: pct(effOf(m)),
      waterM3Da: water, savingPct: refWater > 0 ? round((1 - water / refWater) * 100) : 0,
      yieldKgDa: yieldAt(coverage), pros: c.pros, cons: c.cons, fits: c.fits,
    };
  });
  const ok = methods.filter((x) => x.suitable);
  const yields = ok.map((x) => x.yieldKgDa).filter((y): y is number => y != null);
  const maxY = yields.length ? Math.max(...yields) : null;
  const allSame = maxY != null && yields.every((y) => y === maxY);
  const bestYield = maxY != null && !allSame ? ok.filter((x) => x.yieldKgDa === maxY).map((x) => x.method) : [];
  const leastWater = nir > 0 && ok.length ? ok.reduce((a, b) => (b.waterM3Da < a.waterM3Da ? b : a)).method : null;
  // Most sustainable: the least water among suitable methods whose yield stays within the tolerance of the best.
  const tol = r.sustainableYieldTolerancePct / 100;
  const nearBest = ok.filter((x) => maxY == null || x.yieldKgDa == null || x.yieldKgDa >= maxY * (1 - tol));
  const rec = nir > 0 && nearBest.length ? nearBest.reduce((a, b) => (b.waterM3Da < a.waterM3Da ? b : a)) : null;
  const ref = methods.find((x) => x.method === r.reference)!;
  const yieldGain = rec?.yieldKgDa != null && ref.yieldKgDa ? round(((rec.yieldKgDa - ref.yieldKgDa) / ref.yieldKgDa) * 100) : null;
  const recommendationReason = nir === 0
    ? `${province} ilinde yağış ${p.crop.name} ürününün sezonluk su ihtiyacını karşılıyor; sulama gerekmediği için yöntemler arasında su ve verim farkı yok.`
    : rec ? `${rec.label}, ${p.crop.name} için uygun yöntemler içinde en az suyu (${rec.waterM3Da} m³/da) kullanıyor; salmaya göre tahmini %${rec.savingPct} su tasarrufu sağlıyor` +
      (yieldGain != null ? ` ve tahmini verim farkı %${yieldGain > 0 ? "+" : ""}${yieldGain}.` : "; verim tahmini için veri yok.")
    : "Bu ürün için uygun yöntem bulunamadı.";

  const missing: string[] = ["il bazında TÜİK verim (kg/da) verisi", "tarlanın mevcut sulama yöntemi ve su kaynağı"];
  if (!engine) missing.unshift("bu ürün için verim tepki katsayısı (ky) ve ortalama verim");
  if (!realSoil) missing.push("toprak dokusu (SoilGrids alınamadı)");
  const realData = [
    drought ? `NASA POWER yıllık yağış ${drought.annualPrecip} mm` : null,
    drought ? `Yıllık buharlaşma ihtiyacı (ET₀) ${drought.annualEt0} mm${drought.et0Estimated ? " (sıcaklıktan tahmin)" : " (NASA POWER)"}; kuraklık indeksi ${drought.aridityIndex.toFixed(2)}` : null,
    realSoil ? `ISRIC SoilGrids toprak: ${realSoil.texture} (kum %${realSoil.sand}, kil %${realSoil.clay})` : null,
  ].filter((x): x is string => !!x);
  const estimates = [
    `Ürün su ihtiyacı ${need} mm/sezon (FAO, orta değer)`,
    `Etkili yağış ${rain} mm/sezon (yıllık yağışın yetiştirme dönemine düşen payı)`,
    `Sulama ihtiyacı (net) ${nir} mm/sezon = ${nir} m³/da`,
    "Yöntem randımanı ve dağılım düzgünlüğü: tipik tasarım değerleri (FAO)",
    ...(engine ? [`Verim: FAO-33 su–verim ilişkisi, ky ${engine.ky}; tam sulamada ${round(engine.typicalYield * 100)} kg/da (Türkiye ortalaması, il verimi değil)`] : []),
    ...(sandy ? ["Kumlu toprakta salma randımanı %10 düşürüldü"] : []),
  ];
  const yieldAvailable = engine != null && nir > 0;
  const recM = rec && methods.find((x) => x.method === rec.method)!;
  const summary = nir === 0 ? recommendationReason
    : `${province} ilinde ${p.crop.name} için sezonluk net sulama ihtiyacı ${nir} mm (${nir} m³/da). ` +
      (recM ? `${recM.label} ${recM.waterM3Da} m³/da su kullanır; salmaya (${ref.waterM3Da} m³/da) göre tahmini su tasarrufu %${recM.savingPct}` +
        (yieldGain != null ? `, beklenen verim farkı %${yieldGain > 0 ? "+" : ""}${yieldGain}.` : ". Bu ürün için verim tahmini yapılamıyor.") : "");
  return {
    province, crop: p.crop.name, needMm: need, effectiveRainMm: rain, netIrrigationMm: nir,
    rainfedYieldKgDa: yieldAt(need > 0 ? Math.min(1, rain / need) : 1),
    methods, bestYield, leastWater, recommended: rec?.method ?? null, recommendationReason,
    yieldAvailable: engine != null, confidence: yieldAvailable && realSoil ? "Orta" : "Düşük",
    realData, estimates, missing,
    caveat: "Verimi yalnızca sulama yöntemi belirlemez: toprak yapısı, gübreleme, çeşit, hastalık ve zararlılar, iklim ve uygulama kalitesi de etkilidir. Değerler tahminidir.",
    summary,
  };
}

/** Difference of a method from the farmer's current method (or from salma when it is unknown). */
export function differenceFrom(a: IrrigationAnalysis, current: IrrigationMethod | null, target: IrrigationMethod) {
  const base = a.methods.find((x) => x.method === (current ?? RULES.irrigation.reference))!;
  const t = a.methods.find((x) => x.method === target)!;
  return {
    base: base.method,
    waterM3Da: t.waterM3Da - base.waterM3Da,
    waterPct: base.waterM3Da > 0 ? round(((t.waterM3Da - base.waterM3Da) / base.waterM3Da) * 100) : 0,
    yieldPct: t.yieldKgDa != null && base.yieldKgDa ? round(((t.yieldKgDa - base.yieldKgDa) / base.yieldKgDa) * 100) : null,
  };
}

/** Compact, explicitly named view for the Groq context: the model takes every number from here. */
export function irrigationContext(a: IrrigationAnalysis, current: IrrigationMethod | null = null) {
  return {
    not: "Bu sayılar AGRI BRAIN hesabıdır (tahmini). Sulama sorularında verim ve su tasarrufu sayılarını yalnızca buradan al. tahminiVerim_kg_da null ise kg/dekar değeri verme.",
    il: a.province, urun: a.crop,
    suIhtiyaci_mm_sezon: a.needMm, etkiliYagis_mm_sezon: a.effectiveRainMm, netSulamaIhtiyaci_m3_da: a.netIrrigationMm,
    sulamasizVerim_kg_da: a.rainfedYieldKgDa,
    mevcutYontem: current ? methodLabel(current) : "bilinmiyor (karşılaştırma salmaya göre)",
    yontemler: a.methods.map((m) => {
      const d = differenceFrom(a, current, m.method);
      return { yontem: m.label, uygun: m.suitable, uygunlukNotu: m.suitabilityNote, randiman_yuzde: m.efficiencyPct, suTuketimi_m3_da: m.waterM3Da, salmayaGoreTasarruf_yuzde: m.savingPct, tahminiVerim_kg_da: m.yieldKgDa, mevcutYontemeGoreVerimFarki_yuzde: d.yieldPct, mevcutYontemeGoreSuFarki_m3_da: d.waterM3Da };
    }),
    enYuksekVerim: a.bestYield.length ? a.bestYield.map(methodLabel).join(", ") : "uygun yöntemler arasında verim farkı yok veya verim tahmini yok",
    enAzSu: a.leastWater ? methodLabel(a.leastWater) : null,
    onerilen: a.recommended ? methodLabel(a.recommended) : null, oneriGerekcesi: a.recommendationReason,
    guvenDuzeyi: a.confidence, gercekVeriler: a.realData, varsayimlar: a.estimates, eksikVeriler: a.missing, uyari: a.caveat,
  };
}
export type IrrigationContext = ReturnType<typeof irrigationContext>;
