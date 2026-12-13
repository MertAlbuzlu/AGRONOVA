// Live data: Open-Meteo (weather, ET0, soil moisture) and ISRIC SoilGrids (soil texture, organic carbon).
// Every fetch keeps its last good result in localStorage so a demo survives a network outage.
import { DEFAULT_SOIL, textureOf, type ClimateSummary, type DayWeather, type Soil } from "../engine/engine";
import type { ClimateHistory } from "../modules/historyService";

export interface Province { id: number; name: string; iso: string; lat: number; lon: number; climate: { now: ClimateSummary; y2050: ClimateSummary } | null; history?: ClimateHistory }
/** CMIP6 monthly change to 2040–2059 (added °C to Tmax/Tmin, precipitation ratio), January first. */
export interface MonthDelta { dx: number; dn: number; pr: number }
export interface Current { temp: number; feels: number; humidity: number; wind: number; precip: number; code: number }
export interface Live<T> { data: T; fetchedAt: string; cached: boolean }

async function cachedFetch<T>(key: string, url: string, map: (j: any) => T, timeoutMs = 12000): Promise<Live<T>> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`${res.status}`);
    const live = { data: map(await res.json()), fetchedAt: new Date().toISOString(), cached: false };
    try { localStorage.setItem(key, JSON.stringify(live)); } catch { /* quota: ignore */ }
    return live;
  } catch (e) {
    const old = localStorage.getItem(key);
    if (old) return { ...JSON.parse(old), cached: true };
    throw e;
  }
}

export async function loadProvinces(): Promise<{ provinces: Province[]; source: string; generated: string; cmip6Deltas: MonthDelta[] }> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/provinces.json`);
  return res.json();
}

export async function loadAgri(): Promise<import("../engine/planting").AgriData> {
  const get = (f: string) => fetch(`${import.meta.env.BASE_URL}data/${f}`).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
  const [agri, catalog] = await Promise.all([get("agri.json"), get("catalog.json")]);
  return { ...agri, catalog: catalog.crops, groups: catalog.groups };
}

/** Current weather for many points in one request (provinces, or one province's districts). */
export function currentWeather(ps: { lat: number; lon: number }[], key = "om-current") {
  const lat = ps.map((p) => p.lat).join(","), lon = ps.map((p) => p.lon).join(",");
  return cachedFetch<Current[]>(
    key,
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,precipitation,weather_code&timezone=Europe%2FIstanbul`,
    (j) => (Array.isArray(j) ? j : [j]).map((x: any) => ({
      temp: x.current.temperature_2m, feels: x.current.apparent_temperature, humidity: x.current.relative_humidity_2m,
      wind: x.current.wind_speed_10m, precip: x.current.precipitation, code: x.current.weather_code,
    }))
  );
}

export interface Forecast { days: DayWeather[]; soilMoisture: number | null }
export function forecast(p: Province) {
  return cachedFetch<Forecast>(
    `om-fc-${p.id}`,
    `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration&hourly=soil_moisture_9_to_27cm&forecast_days=16&timezone=Europe%2FIstanbul`,
    (j) => ({
      days: j.daily.time.map((date: string, i: number) => ({
        date, tmax: j.daily.temperature_2m_max[i], tmin: j.daily.temperature_2m_min[i],
        precip: j.daily.precipitation_sum[i] ?? 0, et0: j.daily.et0_fao_evapotranspiration[i] ?? 0,
      })),
      soilMoisture: j.hourly?.soil_moisture_9_to_27cm?.find((v: number | null) => v != null) ?? null,
    })
  );
}

/** Next 48 hours, hourly: temperature, humidity, wind, precipitation probability and amount (operation window),
 *  plus weather code (hail/thunderstorm), CAPE and model soil moisture (risk assessments). */
export function hourly48(p: Province) {
  return cachedFetch<import("../modules/agriRiskService").HourWeather[]>(
    `om-h48-${p.id}`,
    `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation_probability,precipitation,weather_code,cape,soil_moisture_3_to_9cm&forecast_hours=48&timezone=Europe%2FIstanbul`,
    (j) => j.hourly.time.map((time: string, i: number) => ({
      time, temp: j.hourly.temperature_2m[i], humidity: j.hourly.relative_humidity_2m[i], wind: j.hourly.wind_speed_10m[i],
      precipProb: j.hourly.precipitation_probability?.[i] ?? null, precip: j.hourly.precipitation?.[i] ?? 0,
      code: j.hourly.weather_code?.[i] ?? null, cape: j.hourly.cape?.[i] ?? null, soilMoisture: j.hourly.soil_moisture_3_to_9cm?.[i] ?? null,
    }))
  );
}

export async function soil(p: Province): Promise<Soil> {
  try {
    const live = await cachedFetch<Soil>(
      `sg-${p.id}`,
      `https://rest.isric.org/soilgrids/v2.0/properties/query?lon=${p.lon}&lat=${p.lat}&property=clay&property=sand&property=soc&depth=5-15cm&value=mean`,
      (j) => {
        const get = (name: string) => {
          const l = j.properties.layers.find((x: any) => x.name === name);
          const v = l?.depths?.[0]?.values?.mean;
          return v == null ? null : v / l.unit_measure.d_factor;
        };
        const clay = get("clay"), sand = get("sand"), soc = get("soc");
        if (clay == null || sand == null) throw new Error("no soil data");
        return { clay: Math.round(clay), sand: Math.round(sand), soc: Math.round(soc ?? 10), texture: textureOf(clay, sand), source: "ISRIC SoilGrids (canlı)" };
      },
      8000
    );
    return live.cached ? { ...live.data, source: "ISRIC SoilGrids (önbellek)" } : live.data;
  } catch {
    return DEFAULT_SOIL;
  }
}

// WMO weather codes -> Turkish.
export function weatherText(code: number) {
  if (code === 0) return "Açık";
  if (code <= 3) return "Parçalı bulutlu";
  if (code <= 48) return "Sisli";
  if (code <= 57) return "Çisenti";
  if (code <= 67) return "Yağmurlu";
  if (code <= 77) return "Karlı";
  if (code <= 82) return "Sağanak";
  if (code <= 86) return "Kar sağanağı";
  return "Gök gürültülü";
}

// ---------- Districts (ilçe) ----------
export interface District { id: number; name: string; pid: number; province: string; lat: number; lon: number }
export type DistrictFeature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, District>;
let districtFile: Promise<DistrictFeature[]> | null = null;
/** geoBoundaries TUR ADM2 (973 districts); loaded once, on the first province selection. */
export function loadDistricts(): Promise<DistrictFeature[]> {
  districtFile ??= fetch(`${import.meta.env.BASE_URL}data/districts.geojson`).then((r) => { if (!r.ok) throw new Error("districts"); return r.json(); }).then((fc) => fc.features);
  districtFile.catch(() => { districtFile = null; }); // allow a retry after a failure
  return districtFile;
}

export interface DistrictClimate { climate: { now: ClimateSummary; y2050: ClimateSummary }; history: ClimateHistory; et0FromProvince?: boolean }
let districtClimateFile: Promise<Record<string, DistrictClimate>> | null = null;
/** 10-year climate (2016–2025), 2050 projection and history of every district, precomputed with the provinces' source and
 *  method (NASA POWER, scripts/build-district-climate.mjs) and shipped with the app: no network, no API limit. */
export async function districtClimate(d: District): Promise<DistrictClimate> {
  districtClimateFile ??= fetch(`${import.meta.env.BASE_URL}data/district-climate.json`).then((r) => { if (!r.ok) throw new Error("ilçe iklim dosyası"); return r.json(); }).then((j) => j.districts);
  districtClimateFile.catch(() => { districtClimateFile = null; });
  const c = (await districtClimateFile)[d.id];
  if (!c) throw new Error("bu ilçe için iklim verisi yok");
  return c;
}
