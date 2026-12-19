// Crop reference table.
// kc / stages: FAO-56 (Allen et al. 1998) Tables 11-12, Mediterranean values.
// ky: FAO-33 (Doorenbos & Kassam 1979) seasonal yield response factor.
// Climate ranges: FAO ECOCROP, simplified to annual normals.
// typicalYield: approximate Türkiye average (TÜİK), t/ha. nPerTon: kg N removed per t of yield.
// shortcut: national-average yields, not per-province TÜİK; swap in province yields for a production version.

export interface Crop {
  id: string;
  name: string;
  icon: string;
  perennial: boolean;
  sowMonth: number; // 1-12, season start (sowing / bud break)
  stages: [number, number, number, number]; // ini, dev, mid, late (days)
  kc: [number, number, number]; // ini, mid, end
  ky: number;
  rootDepth: number; // m
  p: number; // FAO-56 depletion fraction
  heatLimit: number; // °C Tmax harmful at mid stage
  typicalYield: number; // t/ha
  yieldUnit: string;
  nPerTon: number;
  legume: boolean;
  tMean: [number, number]; // suitable annual mean temp, °C
  absMinTol: number; // lowest tolerable absolute min, °C (perennials / winter crops)
  hotDaysMax: number; // tolerable days/yr with Tmax >= 35 (999 = winter crop, harvested before summer heat)
  rainMin: number; // mm/yr for rainfed culture
  rainMax: number; // mm/yr above which disease / waterlogging limits the crop
  gddMin: number; // base-10 degree days per year
}

export const CROPS: Crop[] = [
  { id: "wheat", name: "Buğday", icon: "🌾", perennial: false, sowMonth: 10,
    stages: [30, 140, 40, 30], kc: [0.4, 1.15, 0.3], ky: 1.05, rootDepth: 1.2, p: 0.55, heatLimit: 32,
    typicalYield: 2.9, yieldUnit: "t/ha", nPerTon: 25, legume: false,
    tMean: [6, 19], absMinTol: -25, hotDaysMax: 999, rainMin: 350, rainMax: 900, gddMin: 500 },
  { id: "barley", name: "Arpa", icon: "🌾", perennial: false, sowMonth: 10,
    stages: [30, 140, 40, 20], kc: [0.3, 1.15, 0.25], ky: 1.0, rootDepth: 1.0, p: 0.55, heatLimit: 32,
    typicalYield: 2.7, yieldUnit: "t/ha", nPerTon: 22, legume: false,
    tMean: [5, 19], absMinTol: -25, hotDaysMax: 999, rainMin: 300, rainMax: 800, gddMin: 400 },
  { id: "maize", name: "Mısır", icon: "🌽", perennial: false, sowMonth: 4,
    stages: [30, 40, 50, 30], kc: [0.3, 1.2, 0.35], ky: 1.25, rootDepth: 1.0, p: 0.55, heatLimit: 35,
    typicalYield: 9.5, yieldUnit: "t/ha", nPerTon: 20, legume: false,
    tMean: [11, 22], absMinTol: -60, hotDaysMax: 70, rainMin: 500, rainMax: 1300, gddMin: 1400 },
  { id: "cotton", name: "Pamuk", icon: "☁️", perennial: false, sowMonth: 4,
    stages: [30, 50, 60, 55], kc: [0.35, 1.18, 0.6], ky: 0.85, rootDepth: 1.2, p: 0.65, heatLimit: 38,
    typicalYield: 5.0, yieldUnit: "t/ha", nPerTon: 30, legume: false,
    tMean: [15, 22], absMinTol: -60, hotDaysMax: 120, rainMin: 600, rainMax: 800, gddMin: 2000 },
  { id: "sunflower", name: "Ayçiçeği", icon: "🌻", perennial: false, sowMonth: 4,
    stages: [25, 35, 45, 25], kc: [0.35, 1.0, 0.35], ky: 0.95, rootDepth: 1.0, p: 0.45, heatLimit: 35,
    typicalYield: 2.3, yieldUnit: "t/ha", nPerTon: 40, legume: false,
    tMean: [9, 20], absMinTol: -60, hotDaysMax: 60, rainMin: 400, rainMax: 900, gddMin: 1100 },
  { id: "sugarbeet", name: "Şeker pancarı", icon: "🟣", perennial: false, sowMonth: 4,
    stages: [30, 45, 90, 15], kc: [0.35, 1.2, 0.7], ky: 1.1, rootDepth: 0.9, p: 0.55, heatLimit: 35,
    typicalYield: 60, yieldUnit: "t/ha", nPerTon: 4, legume: false,
    tMean: [8, 17], absMinTol: -60, hotDaysMax: 30, rainMin: 550, rainMax: 1100, gddMin: 1000 },
  { id: "potato", name: "Patates", icon: "🥔", perennial: false, sowMonth: 4,
    stages: [25, 30, 45, 30], kc: [0.5, 1.15, 0.75], ky: 1.1, rootDepth: 0.5, p: 0.35, heatLimit: 30,
    typicalYield: 32, yieldUnit: "t/ha", nPerTon: 5, legume: false,
    tMean: [7, 17], absMinTol: -60, hotDaysMax: 20, rainMin: 450, rainMax: 1500, gddMin: 700 },
  { id: "tomato", name: "Domates", icon: "🍅", perennial: false, sowMonth: 5,
    stages: [30, 40, 45, 30], kc: [0.6, 1.15, 0.8], ky: 1.05, rootDepth: 0.8, p: 0.4, heatLimit: 35,
    typicalYield: 60, yieldUnit: "t/ha", nPerTon: 3, legume: false,
    tMean: [12, 22], absMinTol: -60, hotDaysMax: 60, rainMin: 450, rainMax: 1000, gddMin: 1300 },
  { id: "chickpea", name: "Nohut", icon: "🫘", perennial: false, sowMonth: 3,
    stages: [20, 30, 35, 25], kc: [0.4, 1.0, 0.35], ky: 0.9, rootDepth: 0.8, p: 0.5, heatLimit: 35,
    typicalYield: 1.3, yieldUnit: "t/ha", nPerTon: 0, legume: true,
    tMean: [8, 19], absMinTol: -20, hotDaysMax: 40, rainMin: 300, rainMax: 700, gddMin: 800 },
  { id: "lentil", name: "Mercimek", icon: "🟠", perennial: false, sowMonth: 11,
    stages: [20, 30, 60, 40], kc: [0.4, 1.1, 0.3], ky: 0.9, rootDepth: 0.6, p: 0.5, heatLimit: 32,
    typicalYield: 1.4, yieldUnit: "t/ha", nPerTon: 0, legume: true,
    tMean: [7, 19], absMinTol: -20, hotDaysMax: 999, rainMin: 300, rainMax: 700, gddMin: 600 },
  { id: "hazelnut", name: "Fındık", icon: "🌰", perennial: true, sowMonth: 4,
    stages: [30, 50, 90, 40], kc: [0.4, 0.9, 0.65], ky: 1.0, rootDepth: 1.2, p: 0.5, heatLimit: 33,
    typicalYield: 1.0, yieldUnit: "t/ha", nPerTon: 60, legume: false,
    tMean: [11, 16], absMinTol: -15, hotDaysMax: 5, rainMin: 800, rainMax: 2500, gddMin: 900 },
  { id: "olive", name: "Zeytin", icon: "🫒", perennial: true, sowMonth: 3,
    stages: [30, 90, 60, 90], kc: [0.65, 0.7, 0.7], ky: 0.8, rootDepth: 1.5, p: 0.65, heatLimit: 40,
    typicalYield: 2.5, yieldUnit: "t/ha", nPerTon: 15, legume: false,
    tMean: [14, 22], absMinTol: -8, hotDaysMax: 60, rainMin: 400, rainMax: 1100, gddMin: 1500 },
  { id: "grape", name: "Üzüm (bağ)", icon: "🍇", perennial: true, sowMonth: 4,
    stages: [20, 40, 120, 60], kc: [0.3, 0.85, 0.45], ky: 0.85, rootDepth: 1.5, p: 0.45, heatLimit: 38,
    typicalYield: 10, yieldUnit: "t/ha", nPerTon: 6, legume: false,
    tMean: [10, 20], absMinTol: -18, hotDaysMax: 50, rainMin: 400, rainMax: 1000, gddMin: 1300 },
  { id: "apple", name: "Elma", icon: "🍎", perennial: true, sowMonth: 3,
    stages: [30, 50, 130, 30], kc: [0.6, 0.95, 0.7], ky: 1.0, rootDepth: 1.2, p: 0.5, heatLimit: 35,
    typicalYield: 28, yieldUnit: "t/ha", nPerTon: 3, legume: false,
    tMean: [7, 15], absMinTol: -30, hotDaysMax: 10, rainMin: 500, rainMax: 1500, gddMin: 800 },
  { id: "pistachio", name: "Antep fıstığı", icon: "🥜", perennial: true, sowMonth: 4,
    stages: [30, 60, 90, 30], kc: [0.4, 1.0, 0.45], ky: 0.8, rootDepth: 1.5, p: 0.6, heatLimit: 42,
    typicalYield: 1.0, yieldUnit: "t/ha", nPerTon: 50, legume: false,
    tMean: [13, 21], absMinTol: -15, hotDaysMax: 120, rainMin: 250, rainMax: 600, gddMin: 1900 },
  { id: "tea", name: "Çay", icon: "🍵", perennial: true, sowMonth: 5,
    stages: [30, 30, 120, 30], kc: [0.95, 1.0, 1.0], ky: 1.0, rootDepth: 0.9, p: 0.4, heatLimit: 32,
    typicalYield: 9, yieldUnit: "t/ha yaş yaprak", nPerTon: 25, legume: false,
    tMean: [12, 16], absMinTol: -10, hotDaysMax: 2, rainMin: 1300, rainMax: 4000, gddMin: 900 },
];

export const cropById = (id: string) => CROPS.find((c) => c.id === id)!;
