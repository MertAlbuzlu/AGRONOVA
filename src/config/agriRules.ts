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
  climateHistory: true, // 10-year history vs today (forecast anomaly, monthly frequencies, trend)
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
    ilaclama: { label: "İlaçlama", windMax: 15, windIdealMax: 10, windMin: 3, humidityMin: 40, tempMin: 5, tempIdealMin: 10, tempMax: 28, tempIdealMax: 25, precipProbMax: 30, rainFreeAfterH: 2, humidityMax: 100 },
    yaprakGubre: { label: "Yapraktan gübre", windMax: 15, windIdealMax: 10, windMin: 0, humidityMin: 50, tempMin: 5, tempIdealMin: 10, tempMax: 27, tempIdealMax: 24, precipProbMax: 30, rainFreeAfterH: 2, humidityMax: 100 },
    ekim: { label: "Ekim / toprak işleme", windMax: 40, windIdealMax: 25, windMin: 0, humidityMin: 0, tempMin: 0, tempIdealMin: 5, tempMax: 35, tempIdealMax: 30, precipProbMax: 50, rainFreeAfterH: 0, humidityMax: 100 },
    // New operation windows (same 48-hour engine, own limits). humidityMax: above it the hour is "careful" (wet crop / wounds).
    hasat: { label: "Hasat", windMax: 40, windIdealMax: 25, windMin: 0, humidityMin: 0, humidityMax: 85, tempMin: 3, tempIdealMin: 8, tempMax: 35, tempIdealMax: 30, precipProbMax: 20, rainFreeAfterH: 6 },
    budama: { label: "Budama", windMax: 40, windIdealMax: 25, windMin: 0, humidityMin: 0, humidityMax: 95, tempMin: 0, tempIdealMin: 4, tempMax: 30, tempIdealMax: 25, precipProbMax: 30, rainFreeAfterH: 12 },
    topraktanGubre: { label: "Topraktan gübreleme", windMax: 30, windIdealMax: 20, windMin: 0, humidityMin: 0, humidityMax: 100, tempMin: 3, tempIdealMin: 8, tempMax: 32, tempIdealMax: 28, precipProbMax: 60, rainFreeAfterH: 0 },
  },
  /** Rules of the 11 risk assessments (riskCatalogService). Each risk has its own inputs and limits. Soil moisture in m³/m³ (Open-Meteo model, 3–9 cm). */
  riskCatalog: {
    hasat: { rainMm72h: 10, rainHeavyMm72h: 30, rainCriticalMm72h: 50, humidHourPct: 85 },
    budama: { frostC: 0, hardFrostC: -3, severeFrostC: -6, rainMm48h: 5, activeStages: ["Çiçeklenme", "Olgunlaşma"] },
    topraktanGubre: { leachMm48h: 10, leachHighMm48h: 25, leachCriticalMm48h: 50, wetSoil: 0.4, drySoil: 0.12, dryRainMm48h: 2, coldMeanC: 5 },
    // Leaf-wetness proxy: hours with RH ≥ rhMin (or rain) at a temperature that suits most fungi.
    mantar: { rhMin: 90, tMin: 10, tMax: 25, ortaHours: 6, yuksekHours: 10, sensitiveStages: ["Çiçeklenme", "Olgunlaşma"] },
    kokCurumesi: { wetSoil: 0.4, ortaHours: 18, yuksekHours: 36, rain16dMm: 60 },
    // Days 3–12 of the daily forecast (the first 48 h belong to the fungal risk, so the two never repeat each other).
    hastalik: { fromDay: 2, toDay: 12, rainMm: 1, tMin: 15, tMax: 30, ortaDays: 3, yuksekDays: 6, kritikDays: 9, sensitiveStages: ["Çimlenme", "Çiçeklenme", "Olgunlaşma"] },
    // WMO weather codes: 96/99 thunderstorm with hail, 95 thunderstorm. CAPE in J/kg.
    dolu: { hailCodes: [96, 99], stormCode: 95, stormCapeMin: 1000, damageStages: ["Çiçeklenme", "Olgunlaşma", "Hasat"] },
    erozyon: { intenseMmH: 5, veryIntenseMmH: 10, erodibleSandPct: 60, erodibleClayBelowPct: 15 },
    suBaskini: { ortaMm72h: 50, yuksekMm72h: 80, saturatedSoil: 0.42 },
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
    // If a crop's water gap (need − effective rain) grows by at least this much, its overall score may not rise:
    // warming can open the season for cotton or rice, but with a bigger water gap that is not an improvement.
    capGainWhenGapGrowsMm: 50,
    resilientMinScore: 50,
    listMax: 5,
    debounceMs: 150,
  },
  // Nitrogen: fertiliser N recommended = (crop N uptake − soil N supply) / use efficiency. Plants recover only part of
  // the applied N (FAO / IFA: about 30–50 % for cereals), so the balance alone would under-dose by half.
  fertilizer: { nUseEfficiency: 0.5, maxKgHa: 250 },
  kpi: {
    floodEfficiency: 0.5, // classic surface irrigation
    dripEfficiency: 0.9,
  },
  /** Irrigation method comparison (irrigationAnalysisService). Typical design values, not field measurements:
   *  efficiency = application efficiency (FAO Irrigation & Drainage Paper 24, Brouwer et al. FAO Training Manual 4),
   *  uniformity = distribution uniformity (share of the applied water that reaches the driest parts of the field). */
  irrigation: {
    methods: {
      damla: {
        label: "Damla sulama", efficiency: 0.9, uniformity: 0.9,
        pros: ["Su doğrudan kök bölgesine verilir, buharlaşma ve yüzey akışı azdır", "Gübre suyla birlikte verilebilir", "Yabancı ot ve yaprak hastalığı daha az"],
        cons: ["Kurulum maliyeti yüksek", "Damlatıcılar tıkanabilir; filtre bakımı gerekir"],
        fits: "Sıra ekimli sebze, endüstri bitkileri, bağ ve meyve bahçeleri; eğimli ve kumlu arazide de uygundur",
      },
      yeraltiDamla: {
        label: "Yer altı damla sulama", efficiency: 0.95, uniformity: 0.9,
        pros: ["Yüzeyden buharlaşma neredeyse yok", "Toprak işleme ve hasatta borular zarar görmez", "Uzun ömürlü sistem"],
        cons: ["Kurulum maliyeti en yüksek yöntem", "Kök girişi ve tıkanma yerden görülmez", "Tuzluluk yüzeyde birikebilir"],
        fits: "Çok yıllık sıra bitkileri, yonca dışı yem/endüstri bitkileri, bağ ve meyve; düz veya hafif eğimli arazi",
      },
      miniYagmurlama: {
        label: "Mini yağmurlama", efficiency: 0.85, uniformity: 0.85,
        pros: ["Ağaç altında geniş ıslatma alanı", "Damlaya göre tıkanmaya dayanıklı", "Don koruması için de kullanılabilir"],
        cons: ["Rüzgârda sapma olur", "Damlaya göre daha çok buharlaşma"],
        fits: "Meyve ve sert kabuklu bahçeleri (fındık, narenciye, zeytin), kumlu topraklar",
      },
      yagmurlama: {
        label: "Yağmurlama sulama", efficiency: 0.75, uniformity: 0.8,
        pros: ["Sık ekilen tarla bitkilerine uygun", "Engebeli arazide tesviye gerekmez", "Salmaya göre belirgin su tasarrufu"],
        cons: ["Rüzgâr ve sıcakta buharlaşma kaybı", "Yaprak ıslandığı için mantar hastalığı riski", "Enerji (pompa basıncı) gerekir"],
        fits: "Buğday, arpa, yonca, mısır, şeker pancarı gibi tarla bitkileri; hafif ve orta bünyeli topraklar",
      },
      salma: {
        label: "Salma (yüzey) sulama", efficiency: 0.5, uniformity: 0.65,
        pros: ["Kurulum maliyeti en düşük", "Enerji gerektirmez", "Çeltik için zorunlu yöntem"],
        cons: ["Suyun yaklaşık yarısı derine sızma ve akışla kaybolur", "Tarlanın her yeri eşit sulanmaz", "Taban suyu yükselmesi ve tuzlanma riski"],
        fits: "Düz, tesviyeli ve ağır bünyeli (killi) araziler; çeltik",
      },
    },
    reference: "salma", // savings are measured against classic surface irrigation
    sandySalmaEfficiencyDrop: 0.1, // salma loses more to deep percolation on sandy soil
    // Narrow-sown crops: drip lines are not practical (uneconomic) for them.
    closeSownCrops: ["bugday", "arpa", "yulaf", "kanola", "aspir", "kmercimek", "ymercimek", "nohut", "bakla", "bezelye", "ispanak", "yonca", "fig"],
    floodOnlyCrops: ["celtik"],
    sustainableYieldTolerancePct: 3, // a method within this % of the best yield counts as "same yield"
  },
} as const;

export type OperationType = keyof typeof RULES.operations;

/** The 11 assessed risks. Hasat, budama and topraktanGubre also have a 48-hour window in RULES.operations. */
export const RISK_LABELS = {
  hasat: "Hasat riski", budama: "Budama riski", topraktanGubre: "Topraktan gübreleme riski",
  mantar: "Mantar hastalığı riski", kokCurumesi: "Kök çürümesi riski", zararli: "Zararlı baskısı", hastalik: "Hastalık gelişim riski",
  dolu: "Dolu riski", tuzluluk: "Toprak tuzluluğu riski", erozyon: "Erozyon riski", suBaskini: "Su baskını riski",
} as const;
export type AssessedRisk = keyof typeof RISK_LABELS;
export type RiskKind = OperationType | AssessedRisk;
export const RISK_GROUPS = [
  { id: "islem", label: "Tarımsal İşlemler", kinds: ["ilaclama", "yaprakGubre", "ekim", "hasat", "budama", "topraktanGubre"] },
  { id: "saglik", label: "Bitki Sağlığı", kinds: ["mantar", "kokCurumesi", "zararli", "hastalik"] },
  { id: "diger", label: "Diğer Riskler", kinds: ["dolu", "tuzluluk", "erozyon", "suBaskini"] },
] as const satisfies readonly { id: string; label: string; kinds: readonly RiskKind[] }[];
