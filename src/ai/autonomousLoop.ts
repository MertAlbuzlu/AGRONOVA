// The autonomous decision loop, without React: SENSE (forecast, soil) -> COMPUTE (engine) -> DECIDE (Groq or rules)
// -> GUARD (safety rules) -> ACT (autonomy level). The panel only triggers it and shows the result.
import { cropById } from "../data/crops";
import { forecastYield, planFertilizer, planIrrigation, stageOn, suitability, type IrrigationPlan, type Suitability } from "../engine/engine";
import { localShare, recommend, topByTon, type AgriData } from "../engine/planting";
import { methodLabel, type IrrigationMethod } from "../modules/irrigationAnalysisService";
import type { TraceCrop } from "../modules/aiAdvisorService";
import { cropRisks, type RiskReport } from "../modules/agriRiskService";
import { lowerWaterAlternatives, type AlternativesResult, type DroughtAnalysis } from "../modules/waterDroughtService";
import type { ProductSuitability, ProvinceProfile } from "../domain/profile";
import { RULES } from "../config/agriRules";
import { forecast, soil, type Current, type Province } from "../services/live";
import { buildContext, decideWithAI, decideWithRules, guard, type Context, type Guarded } from "./agent";

export type DecisionStatus = "bekliyor" | "uygulandı" | "reddedildi";
/** Water need, risks and alternatives of the loop's own crop, captured when it ran (not the panel's comparison set). */
export interface LoopTrace { crop: TraceCrop | null; risks: RiskReport | null; alternatives: AlternativesResult | null }
export interface LoopResult { ctx: Context; plan: IrrigationPlan; out: Guarded; fetchedAt: string; cached: boolean; trace: LoopTrace }

export interface LoopInput {
  province: Province & { climate: NonNullable<Province["climate"]> };
  placeLabel: string; // "İl › İlçe" when a district is open
  cropId: string; // engine crop id
  method: IrrigationMethod;
  agri: AgriData | null;
  current: Current | null;
  ranked: { now: Suitability[]; fut: Suitability[] };
  loopCatalog: ProductSuitability | null; // the same crop in the province profile, when the profile has it
  profile: ProvinceProfile | null;
  drought: DroughtAnalysis | null;
  apiKey: string;
  autonomy: number;
}
export interface LoopHooks {
  onStep: (step: number) => void; // 0 Algıla … 4 Plana ekle; the caller sets 5 (done) after applying the result
  onAiFallback: (message: string) => void; // Groq failed, rules decided instead
}
/** Network and AI calls, replaceable in tests. */
export interface LoopDeps { forecast: typeof forecast; soil: typeof soil; decideWithAI: typeof decideWithAI }
const DEFAULT_DEPS: LoopDeps = { forecast, soil, decideWithAI };

export interface LoopOutput {
  result: LoopResult;
  status: DecisionStatus[];
  log: string[]; // log lines in the order they happened
}

/** Runs one loop. Throws when the forecast or soil data cannot be fetched (the caller shows "Veri alınamadı"). */
export async function runAutonomousLoop(i: LoopInput, hooks: LoopHooks, deps: LoopDeps = DEFAULT_DEPS): Promise<LoopOutput> {
  const { province, placeLabel, method, agri, current, loopCatalog, profile } = i;
  const crop = cropById(i.cropId);
  hooks.onStep(0);
  const [fc, sl] = await Promise.all([deps.forecast(province), deps.soil(province)]);
  hooks.onStep(1);
  const st = stageOn(crop, new Date());
  const now = suitability(crop, province.climate.now), fut = suitability(crop, province.climate.y2050);
  // Real production beats the simplified climate model: if TÜİK shows the crop is grown here,
  // lift today's suitability and keep only the model's 2050 change on top of it.
  const local = agri ? localShare(agri, province.name, crop.id) : 0;
  const evidence = local >= 1 ? 85 : local > 0 ? 70 : 0;
  if (evidence > now.score) {
    const delta = fut.score - now.score;
    now.score = evidence;
    now.limits = now.limits.filter((l) => l.includes("sulama"));
    fut.score = Math.max(0, Math.min(100, evidence + delta));
  }
  const plan = planIrrigation(crop, sl, fc.data.days, fc.data.soilMoisture, "damla", RULES.irrigation.methods[method].efficiency);
  const y = forecastYield(crop, now.score, plan);
  const f = planFertilizer(crop, sl, y.potential, fc.data.days, st);
  const month = new Date().getMonth() + 1;
  const extra = agri ? {
    ilUretimi: topByTon(agri, province.name, 8).map((c) => ({ urun: c.name, ton: Math.round(c.ton), turkiyePayi: +c.share.toFixed(1) })),
    ekimOnerileri: recommend(agri, province.name, province.climate.now, province.climate.y2050, month).slice(0, 8).map((r) => ({ urun: r.crop.name, zaman: r.when, etiketler: r.tags, yeterlilik: r.selfPercent == null ? null : Math.round(r.selfPercent) })),
  } : {};
  const ctx = buildContext({ ...province, name: placeLabel }, crop, now, fut, i.ranked, st, current, sl, plan, y, f, methodLabel(method), extra);
  hooks.onStep(2);
  let out, mode: "ai" | "kural" = "kural";
  if (i.apiKey) {
    try { out = await deps.decideWithAI(i.apiKey, ctx); mode = "ai"; }
    catch (e) { hooks.onAiFallback(`Yapay zekâ çağrısı başarısız, kural tabanlı motora geçildi: ${(e as Error).message}`); out = decideWithRules(ctx); }
  } else out = decideWithRules(ctx);
  hooks.onStep(3);
  const g = guard(out, ctx, mode);
  hooks.onStep(4);
  // Level 3: auto-apply confident decisions; level 2: wait for approval; level 1: advisory only.
  const status: DecisionStatus[] = g.kararlar.map((d) => (i.autonomy === 3 && d.guven >= 0.6 ? "uygulandı" : "bekliyor"));
  const trace: LoopTrace = {
    crop: loopCatalog ? { name: crop.name, needMm: loopCatalog.waterBalance.requirement, effectiveRainMm: loopCatalog.waterBalance.effectiveRain, method: methodLabel(method), irrigationMm: plan.totalGross } : null,
    risks: loopCatalog ? cropRisks(loopCatalog, fc.data.days) : null,
    alternatives: loopCatalog && profile ? lowerWaterAlternatives(profile, loopCatalog.crop.key, i.drought) : null,
  };
  const log: string[] = [];
  g.kararlar.forEach((d, k) => status[k] === "uygulandı" && log.push(`Otomatik plana eklendi: ${d.baslik} (güven %${Math.round(d.guven * 100)})`));
  g.duzeltmeler.forEach((x) => log.push(`Güvenlik düzeltmesi: ${x}`));
  return { result: { ctx, plan, out: g, fetchedAt: fc.fetchedAt, cached: fc.cached, trace }, status, log };
}
