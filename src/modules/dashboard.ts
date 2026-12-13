// One derived view of the whole decision state: everything the KPI strip, the panels and the AI context show.
// The UI only renders this; changing province, crop, comparison set, scenario or forecast recomputes all of it together.
import { FEATURES, type OperationType } from "../config/agriRules";
import type { DayWeather, Soil } from "../engine/engine";
import type { AgriData } from "../engine/planting";
import type { Current, Province } from "../services/live";
import { compareCrops, type ComparisonResult } from "./cropComparisonService";
import { lowerWaterAlternatives, sustainabilityKpis, type AlternativesResult, type DroughtAnalysis, type SustainabilityKpis } from "./waterDroughtService";
import { cropRisks, operationWindows, type HourWeather, type OperationWindow, type RiskReport } from "./agriRiskService";
import { analyzeHistory, type HistoryInsight } from "./historyService";
import { analyzeIrrigation, type IrrigationAnalysis } from "./irrigationAnalysisService";
import { assessAllRisks, type RiskAssessment } from "./riskCatalogService";
import type { AssessedRisk } from "../config/agriRules";
import { BASE_SCENARIO, runScenario, type Scenario, type ScenarioResult } from "./climateScenarioService";
import { buildAdvisorContext, type AdvisorContext } from "./aiAdvisorService";

export interface DashboardInput {
  agri: AgriData | null;
  province: Province | null;
  productKey: string | null;
  compareKeys: string[];
  scenario: Scenario;
  days: DayWeather[] | null; // 16-day forecast for the province
  hours: HourWeather[] | null; // 48-hour hourly forecast
  operation: OperationType;
  soil?: Soil | null; // ISRIC SoilGrids (erosion)
  historySource?: string; // where province.history comes from (il or ilçe centre)
  district?: string | null; // open district (its climate is in province.climate)
  weather: Current | null;
  weatherCached?: boolean;
  today?: Date;
  features?: Partial<Record<keyof typeof FEATURES, boolean>>;
}

export interface Dashboard {
  ready: boolean;
  scenarioResult: ScenarioResult | null;
  drought: DroughtAnalysis | null;
  comparison: ComparisonResult | null;
  alternatives: AlternativesResult | null;
  kpis: SustainabilityKpis | null;
  risks: RiskReport | null;
  spray: OperationWindow | null;
  assessments: Record<AssessedRisk, RiskAssessment> | null; // the 11 grouped risks
  history: HistoryInsight | null; // the last 10 years against today
  irrigation: IrrigationAnalysis | null; // irrigation method comparison for the selected crop (today's climate)
  advisor: AdvisorContext;
}

export function deriveDashboard(i: DashboardInput): Dashboard {
  const f = { ...FEATURES, ...i.features };
  const today = i.today ?? new Date();
  const p = i.province;
  const sr = i.agri && p?.climate ? runScenario(i.agri, p.name, p.climate, f.climateScenario ? i.scenario : BASE_SCENARIO, today) : null;
  const drought = sr && f.waterDrought ? sr.drought : null;
  const comparison = sr && f.cropComparison ? compareCrops(sr.profile, i.compareKeys, sr.climate, drought, today) : null;
  const alternatives = sr && f.waterDrought ? lowerWaterAlternatives(sr.profile, i.productKey, drought) : null;
  const resilience = sr && i.productKey && sr.scores[i.productKey] ? sr.scores[i.productKey].dims.resilience.score : null;
  // Same irrigation analysis as the card, on the KPI strip's (scenario-aware) profile, so the two never disagree.
  const kpiIrr = sr && f.waterDrought && p && i.productKey ? analyzeIrrigation({ province: p.name, crop: sr.profile.productSuitabilityMap[i.productKey] ?? null, drought: sr.drought, soil: i.soil ?? null }) : null;
  const kpis = alternatives && f.kpiStrip ? sustainabilityKpis(alternatives, resilience, kpiIrr) : null;
  // Weather risks are about the real forecast, so they use the base (today's) profile, not the scenario.
  const baseCrop = sr && i.productKey ? sr.baseProfile.productSuitabilityMap[i.productKey] ?? null : null;
  const risks = sr && f.agriRisk ? cropRisks(baseCrop, i.days, today) : null;
  const spray = p && f.sprayWindow ? operationWindows(i.hours, i.operation, today) : null;
  const assessments = sr && f.agriRisk ? assessAllRisks({ crop: baseCrop, days: i.days, hours: i.hours, soil: i.soil ?? null, today }) : null;
  const irrigation = sr && f.waterDrought && p ? analyzeIrrigation({ province: i.district ? `${p.name} › ${i.district}` : p.name, crop: baseCrop, drought: sr.baseDrought, soil: i.soil ?? null }) : null;
  const history = p?.history && f.climateHistory ? analyzeHistory(p.history, i.days, today, i.historySource ?? "NASA POWER") : null;
  const advisor = buildAdvisorContext({
    province: p?.name ?? null, district: i.district ?? null, regime: sr?.profile.regime ?? null, scenarioResult: sr, scenario: i.scenario,
    weather: i.weather, weatherCached: i.weatherCached, comparison, drought, alternatives, risks, spray, irrigation, history,
  });
  return { ready: !!sr, scenarioResult: sr, drought, comparison, alternatives, kpis, risks, spray, assessments, irrigation, history, advisor };
}
