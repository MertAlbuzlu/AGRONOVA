// 16-day forecast, 48-hour forecast and soil for the selected place (the district centre when a district is open).
import { useEffect, useState } from "react";
import { forecast, hourly48, soil as fetchSoil, type Province } from "../services/live";
import type { HourWeather } from "../modules/agriRiskService";
import type { DayWeather, Soil } from "../engine/engine";

export function usePlaceForecast(activeProvince: Province | null) {
  // Forecasts are stored with the province they belong to, so a stale one is never shown for another province.
  // Forecasts and soil for the selected place (the district centre when a district is open), stored with its id.
  const [fc, setFc] = useState<{ id: number; days: DayWeather[] } | null>(null);
  const [hr, setHr] = useState<{ id: number; hours: HourWeather[] } | null>(null);
  const [sl, setSl] = useState<{ id: number; soil: Soil } | null>(null);
  useEffect(() => {
    if (!activeProvince) return;
    const p = activeProvince, id = p.id;
    forecast(p).then((f) => setFc({ id, days: f.data.days })).catch(() => setFc(null));
    hourly48(p).then((h) => setHr({ id, hours: h.data })).catch(() => setHr(null));
    fetchSoil(p).then((s) => setSl({ id, soil: s }));
  }, [activeProvince]);
  const days = fc && fc.id === activeProvince?.id ? fc.days : null;
  const hours = hr && hr.id === activeProvince?.id ? hr.hours : null;
  const soilNow = sl && sl.id === activeProvince?.id ? sl.soil : null;
  return { days, hours, soilNow };
}
