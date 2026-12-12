// Every threshold, weight and feature flag of the decision modules, in one place.
// Change a value here, not in the services. Sources are noted where a value comes from literature.

/** Turn modules on or off independently. A disabled module's UI is hidden and its data is left out of the AI context. */
export const FEATURES = {
  cropComparison: true,
  waterDrought: true,
  agriRisk: true,
  sprayWindow: true,
  climateScenario: true,
  aiAdvisor: true,
  kpiStrip: true,
  darkMode: true,
  demoMode: true, // shows the "Demo" button; the guided bar itself starts closed
} as const;
export type FeatureKey = keyof typeof FEATURES;

export const RULES = {
  comparison: {
    // Weights of the four dimensions in the overall score (sum 1).
    weights: { water: 0.3, resilience: 0.3, conditions: 0.25, season: 0.15 },
    maxCompared: 3,
    // Water score: share of the crop's need covered by effective rain, and how small the need is.
    waterCoverageWeight: 0.6,
    waterNeedRefMm: 1200, // need at which the "low need" part reaches 0 (rice, tea)
    // Climate resilience: frost margin (absolute winter minimum minus the crop's tolerance), heat sum, drought.
    frostMarginFullC: 6, // margin ≥ this → full frost score
    frostMarginZeroC: -4, // margin ≤ this → zero
    hotDayPenalty: 0.6, // points per day above 35 °C, capped
    hotDayPenaltyMax: 25,
    // Season fit: months until the planting window opens (0 = open now).
    seasonScoreByMonthsAhead: [100, 80, 65, 50, 40, 30, 20],
    tieMargin: 2, // points: closer than this is reported as a tie
  },
  drought: {
    // UNEP aridity index = annual precipitation / annual reference evapotranspiration (ET₀).
    aridity: { kritik: 0.2, yuksek: 0.5, orta: 0.65 }, // < 0.2 arid, < 0.5 semi-arid, < 0.65 dry sub-humid, else humid
    hotDaysBumpAt: 30, // this many days ≥ 35 °C per year raise the risk one level
    // ET₀ fallback when NASA POWER ET₀ is missing: simple linear estimate from mean temperature (flagged as estimated).
    et0FallbackBase: 600,
    et0FallbackPerC: 35,
    altMinSavingPct: 10, // an alternative must save at least this much water
    altMax: 3,
  },
  risk: {
    frostKillC: -2, // night minimum at or below this hurts sensitive stages badly
    frostWarnC: 0,
    sensitiveToFrost: ["Çimlenme", "Çiçeklenme"],
    heatStressC: 35,
    heatWarnC: 32,
    heatSensitive: ["Çiçeklenme", "Olgunlaşma"],
    heavyRainMm: 30, // mm/day
    heavyRainWarnMm: 20,
    rainSensitive: ["Ekim", "Çiçeklenme", "Hasat"],
    acuteHorizonDays: 3, // frost / heat / heavy rain: next 72 hours
    droughtHorizonDays: 16, // whole Open-Meteo forecast
    droughtDeficitWarnMm: 25, // ET₀ minus rain over the horizon
    droughtDeficitHighMm: 50,
    growthColdC: 5, // 7-day mean below this: growth stalls
    // Approximate stage split of the season between planting and harvest (share of elapsed season).
    stageSplit: { germination: 0.35, flowering: 0.7 },
    perennialFloweringMonths: [3, 4, 5],
  },
  /** 48-hour operation window. Each operation type has its own limits. Wind in km/h, humidity %, probability %. */
  operations: {
    // tempMin: below it the operation is not advised (products do not work / frozen soil); tempIdealMin: below it, careful.
    ilaclama: { label: "İlaçlama", windMax: 15, windIdealMax: 10, windMin: 3, humidityMin: 40, tempMin: 5, tempIdealMin: 10, tempMax: 28, tempIdealMax: 25, precipProbMax: 30, rainFreeAfterH: 2 },
    yaprakGubre: { label: "Yapraktan gübre", windMax: 15, windIdealMax: 10, windMin: 0, humidityMin: 50, tempMin: 5, tempIdealMin: 10, tempMax: 27, tempIdealMax: 24, precipProbMax: 30, rainFreeAfterH: 2 },
    ekim: { label: "Ekim / toprak işleme", windMax: 40, windIdealMax: 25, windMin: 0, humidityMin: 0, tempMin: 0, tempIdealMin: 5, tempMax: 35, tempIdealMax: 30, precipProbMax: 50, rainFreeAfterH: 0 },
  },
  workHours: { from: 5, to: 21 }, // operations are suggested only in these local hours
  scenario: {
    temp: { min: 0, max: 4, step: 0.5 },
    precip: { min: -40, max: 20, step: 5 },
    severeDrought: { dT: 2.5, dP: -30 },
    demo: { dT: 2, dP: -25 },
    // Simplified climate response per +1 °C (documented approximations, not a climate model):
    gddPerDegree: 210, // ≈ days per year above 10 °C in Türkiye
    frostDaysPerDegree: 8,
    hotDaysPerDegree: 6,
    riskDrop: 5, // score drop that puts a crop "at risk"
    resilientMinScore: 50,
    listMax: 5,
    debounceMs: 150,
  },
  kpi: {
    floodEfficiency: 0.5, // classic surface irrigation
    dripEfficiency: 0.9,
  },
} as const;

export type OperationType = keyof typeof RULES.operations;
