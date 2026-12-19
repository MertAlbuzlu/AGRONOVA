// The map's active layer (live weather, water balance today/2050, or a product map) and what it draws:
// province and district colours, tooltip lines and the legend.
import { useCallback, useMemo, useRef, useState, type Dispatch } from "react";
import type { Current, Live, Province } from "../services/live";
import type { AgriData } from "../engine/planting";
import type { ProvinceProfile, SelectionAction } from "../domain/profile";
import { LEVEL_LABEL } from "../domain/suitability";
import { cropColor, cropScoreRange, GROUP_COLORS, groupShares, legendFor, NO_DATA, scale, shareToT, WEATHER, weatherColor, type LayerId, type ProductSelection } from "../map/layers";

interface Input {
  provinces: Province[] | null;
  agri: AgriData | null;
  profiles: Record<string, ProvinceProfile>;
  weather: Live<Current[]> | null;
  profile: ProvinceProfile | null;
  baseProvince: Province | null;
  districtCurrent: (id: number) => Current | null;
  dispatch: Dispatch<SelectionAction>;
}

export function useMapLayer({ provinces, agri, profiles, weather, profile, baseProvince, districtCurrent, dispatch }: Input) {
  const [layer, setLayer] = useState<LayerId>("water"); // opens on the water balance: the problem the app solves, at a glance
  const [productSel, setProductSel] = useState<ProductSelection | null>(null);
  const [mapYear, setMapYear] = useState<"now" | "2050">("now"); // water balance map: today or the 2050 projection

  // Picking a single crop on the map also selects it in the panels.
  const lastWeather = useRef<LayerId>("water"); // map to go back to when the product map is closed
  const pickProduct = (s: ProductSelection) => {
    if (layer !== "urun") lastWeather.current = layer;
    setProductSel(s);
    setLayer("urun");
    if (s.kind === "crop" && profile) dispatch({ type: "product", product: s.key });
  };

  // Map colours for the active layer.
  const shares = useMemo(() => (agri && productSel?.kind === "group" ? groupShares(agri, productSel.key) : null), [agri, productSel]);
  const maxShare = shares ? Math.max(...Object.values(shares)) : 0;
  const range = useMemo(() => (productSel?.kind === "crop" ? cropScoreRange(profiles, productSel.key) : ([0, 1] as [number, number])), [profiles, productSel]);
  const fill = useCallback((id: number) => {
    if (!provinces) return NO_DATA;
    const p = provinces[id];
    if (layer === "water" && mapYear === "2050" && p.climate) return weatherColor("water", p.climate.y2050.annualPrecip - p.climate.y2050.annualEt0!);
    if (layer !== "urun") return weatherColor(layer, WEATHER[layer].value(p, weather?.data[id]));
    if (!productSel) return NO_DATA;
    if (productSel.kind === "group") return scale(GROUP_COLORS, shareToT(shares?.[p.name] ?? 0, maxShare));
    return cropColor(profiles[p.name], productSel.key, range);
  }, [provinces, layer, weather, productSel, shares, maxShare, profiles, range, mapYear]);
  // Districts take the live weather layers' colours from their own centre; other layers show the province colour through.
  const districtFill = useCallback((id: number) => {
    if (!baseProvince || (layer !== "temp" && layer !== "feels" && layer !== "humidity")) return null;
    const c = districtCurrent(id);
    return c ? weatherColor(layer, WEATHER[layer].value(baseProvince, c)) : null;
  }, [layer, baseProvince, districtCurrent]);
  const tooltipLines = useCallback((id: number): string[] => {
    if (!provinces || !agri) return [];
    const name = provinces[id].name;
    const pr = profiles[name];
    if (layer === "urun" && productSel?.kind === "group") return [`${agri.groups.find((g) => g.key === productSel.key)!.name}: Türkiye üretiminin %${(shares?.[name] ?? 0).toFixed(1)}'i`];
    if (layer === "urun" && productSel?.kind === "crop") {
      const s = pr?.productSuitabilityMap[productSel.key];
      return s ? [`${s.crop.name}: ${s.status === "YESIL" ? `yetişir · ${LEVEL_LABEL[s.suitabilityLevel]}` : "yetişmez"}`] : [];
    }
    const c = provinces[id].climate;
    if (layer === "water" && c) return [`Su dengesi: bugün ${c.now.annualPrecip - c.now.annualEt0!} → 2050 ${c.y2050.annualPrecip - c.y2050.annualEt0!} mm/yıl`];
    return pr ? ["En çok üretilen: " + pr.top4Products.slice(0, 3).map((k) => pr.productSuitabilityMap[k].crop.name).join(", ")] : [];
  }, [provinces, agri, profiles, layer, productSel, shares]);
  const legend0 = legendFor(layer, productSel, agri);
  const legend = layer === "water" && mapYear === "2050" ? { ...legend0, title: "Su dengesi · 2050 projeksiyonu", note: "CMIP6 SSP2-4.5, 2040–2059" } : legend0;

  return { layer, setLayer, productSel, setProductSel, mapYear, setMapYear, lastWeather, pickProduct, fill, districtFill, tooltipLines, legend };
}
