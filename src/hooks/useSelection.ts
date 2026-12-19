// Province, district and product selection, and the place everything else is computed for
// (the district centre and its climate when a district is open, otherwise the province).
import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { currentWeather, districtClimate, loadDistricts, type Current, type DistrictClimate, type DistrictFeature, type Live, type Province } from "../services/live";
import type { AgriData } from "../engine/planting";
import { buildProvinceProfile, selectionReducer, type ProvinceProfile } from "../domain/profile";

export function useSelection({ agri, provinces, profiles, weather }: { agri: AgriData | null; provinces: Province[] | null; profiles: Record<string, ProvinceProfile>; weather: Live<Current[]> | null }) {
  // One selection state: picking a province (map, list or dropdown) resets the product to its largest crop.
  const [sel, dispatch] = useReducer(selectionReducer, { province: null, product: null });
  const provinceProfile = sel.province ? profiles[sel.province] ?? null : null;
  const selected = provinces && sel.province ? provinces.findIndex((p) => p.name === sel.province) : null;
  const [district, setDistrict] = useState<number | null>(null); // district (ilçe) feature id within the selected province
  const setSelected = useCallback((id: number | null) => {
    const name = id == null || !provinces ? null : provinces[id].name;
    setDistrict(null);
    dispatch({ type: "province", province: name, profile: name ? profiles[name] ?? null : null });
  }, [provinces, profiles]);

  // Districts: boundaries load on the first province selection; live weather for the province's districts in one request;
  // a district's 10-year climate is fetched when it is clicked and then drives the panel, the modules and the AI.
  const [allDistricts, setAllDistricts] = useState<DistrictFeature[] | null>(null);
  useEffect(() => { if (selected != null && selected >= 0 && !allDistricts) loadDistricts().then(setAllDistricts).catch(() => undefined); }, [selected, allDistricts]);
  const provDistricts = useMemo(() => (selected != null && selected >= 0 && allDistricts ? allDistricts.filter((d) => d.properties.pid === selected) : null), [allDistricts, selected]);
  const dFeat = provDistricts?.find((d) => d.properties.id === district)?.properties ?? null;
  const [dw, setDw] = useState<{ pid: number; data: Current[] } | null>(null);
  useEffect(() => {
    if (!provDistricts?.length || selected == null) return;
    currentWeather(provDistricts.map((d) => d.properties), `om-dcur-${selected}`).then((r) => setDw({ pid: selected, data: r.data })).catch(() => setDw(null));
  }, [provDistricts, selected]);
  const districtCurrent = useCallback((id: number) => {
    const i = provDistricts?.findIndex((d) => d.properties.id === id) ?? -1;
    return i >= 0 && dw?.pid === selected ? dw.data[i] ?? null : null;
  }, [provDistricts, dw, selected]);
  const [dc, setDc] = useState<{ id: number; data: DistrictClimate } | { id: number; error: string } | null>(null);
  const pickDistrict = useCallback((id: number | null) => {
    setDistrict(id);
    const d = provDistricts?.find((x) => x.properties.id === id)?.properties;
    if (id == null || !d) return;
    setDc(null);
    districtClimate(d).then((data) => setDc({ id, data })).catch((e) => setDc({ id, error: (e as Error).message }));
  }, [provDistricts]);
  const dClim = dc && dc.id === district && "data" in dc ? dc.data : null;
  const districtStatus: "ok" | "error" | "loading" | null = dFeat ? (dClim ? "ok" : dc && dc.id === district && "error" in dc ? "error" : "loading") : null;
  // With a district's climate loaded, crop suitability and water balance use it; TÜİK production stays province-level.
  const districtProfile = useMemo(() => (agri && sel.province && dClim ? buildProvinceProfile(agri, sel.province, dClim.climate) : null), [agri, sel.province, dClim]);
  const profile = districtProfile ?? provinceProfile;
  const baseProvince = selected != null && selected >= 0 && provinces ? provinces[selected] : null;
  const activeProvince = useMemo<Province | null>(() => (baseProvince && dFeat && dClim
    ? { ...baseProvince, id: 1000 + dFeat.id, lat: dFeat.lat, lon: dFeat.lon, climate: dClim.climate, history: dClim.history } // own id: forecasts are cached per id
    : baseProvince), [baseProvince, dFeat, dClim]);
  const activeCurrent = (dFeat ? districtCurrent(dFeat.id) : null) ?? (selected != null && weather ? weather.data[selected] ?? null : null);
  useEffect(() => { if (profile && !sel.product) dispatch({ type: "product", product: profile.top4Products[0] }); }, [profile, sel.product]);

  return { sel, dispatch, selected, setSelected, district, provDistricts, dFeat, districtCurrent, pickDistrict, dc, dClim, districtStatus, profile, baseProvince, activeProvince, activeCurrent };
}
