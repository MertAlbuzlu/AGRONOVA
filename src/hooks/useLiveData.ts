// App-wide data: provinces, TÜİK/catalog data, live weather for all provinces, and every province's crop profile.
import { useEffect, useMemo, useState } from "react";
import { currentWeather, forecast, hourly48, loadAgri, loadProvinces, type Current, type Live, type Province } from "../services/live";
import type { AgriData } from "../engine/planting";
import { buildAllProfiles } from "../domain/profile";

export function useLiveData() {
  const [provinces, setProvinces] = useState<Province[] | null>(null);
  const [weather, setWeather] = useState<Live<Current[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [agri, setAgri] = useState<AgriData | null>(null);

  useEffect(() => { loadAgri().then(setAgri).catch((e) => setError(`Tarım verisi yüklenemedi: ${e.message}`)); }, []);
  useEffect(() => { loadProvinces().then((d) => setProvinces(d.provinces)).catch((e) => setError(`İl verisi yüklenemedi: ${e.message}`)); }, []);
  useEffect(() => {
    if (!provinces) return;
    const load = () => currentWeather(provinces).then(setWeather).catch((e) => setError(`Canlı hava verisi alınamadı: ${e.message}`));
    load();
    const t = setInterval(load, 10 * 60 * 1000); // Open-Meteo updates hourly; refresh every 10 min
    return () => clearInterval(t);
  }, [provinces]);

  // Demo provinces: keep their forecasts saved, so the demo runs even when Open-Meteo is rate-limited or offline.
  // Copies younger than their max age are reused, so this costs no requests on most starts.
  useEffect(() => {
    if (!provinces) return;
    (async () => {
      for (const n of ["Van", "Adana", "Konya"]) {
        const p = provinces.find((x) => x.name === n);
        if (p) { await forecast(p).catch(() => undefined); await hourly48(p).catch(() => undefined); }
      }
    })();
  }, [provinces]);

  // Every province's crop profile, computed once: drives the product map colours and the panels.
  const profiles = useMemo(() => (agri && provinces ? buildAllProfiles(agri, provinces) : {}), [agri, provinces]);
  const sortedNames = useMemo(() => (provinces ?? []).map((p) => p.name).sort((a, b) => a.localeCompare(b, "tr")), [provinces]);

  return { provinces, weather, error, agri, profiles, sortedNames };
}
