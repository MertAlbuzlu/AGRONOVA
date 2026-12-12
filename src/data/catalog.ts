// Planting catalogue types. The data itself lives in public/data/catalog.json so a new crop is a JSON edit.
// Windows follow the general Turkish field calendar (Tarım ve Orman Bakanlığı / TAGEM grower guides),
// reduced to three winter regimes; waterNeed is the mid value of FAO-33/FAO-56 seasonal crop water use.
// shortcut: three winter regimes instead of district-level calendars; confirm locally with İl Tarım Müdürlüğü.

export type Regime = "ılıman" | "orta" | "sert";
export type Method = "tohum" | "fide" | "fidan" | "yumru/soğan";
export type Group = "tarla" | "baklagil" | "yağlı tohum" | "sebze" | "meyve" | "sert kabuklu" | "yem";

export interface CatalogCrop {
  key: string;
  name: string;
  icon: string;
  group: Group;
  method: Method;
  tuik: string[]; // production codes in agri.json
  balance?: string; // self-sufficiency / import code (TÜİK denge tabloları)
  windows: Record<Regime, number[]>; // sowing / planting months 1-12
  harvest: Record<Regime, number[]>; // harvest months 1-12
  absMinTol: number; // lowest winter temperature the crop survives where it overwinters (°C)
  gddMin: number; // base-10 degree days per year it needs to mature
  waterNeed: number; // seasonal crop water use, mm
  minAnnualPrecip?: number; // rain-dependent crops (tea, hazelnut): below this the crop is not viable without its humid climate
  engineId?: string; // crop id in data/crops.ts (FAO irrigation / yield model)
  note?: string;
}

export interface CropGroup { key: string; name: string; icon: string; crops: string[] }

export interface Catalog { source: string; crops: CatalogCrop[]; groups: CropGroup[] }
