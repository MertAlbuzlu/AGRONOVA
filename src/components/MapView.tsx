import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { specialties, type AgriData } from "../engine/planting";
import { weatherText, type Current, type Province } from "../services/live";

export type LayerId = "temp" | "feels" | "humidity" | "water" | "warming";

// Base maps under the province colours. Relief shows the terrain (coast vs plateau vs mountains) without
// competing with the colours; imagery is for close-up context only, since the data is province-level.
export type BasemapId = "sade" | "rolyef" | "uydu";
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
export const BASEMAPS: Record<BasemapId, { label: string; url: string | null; attribution: string; fillOpacity: number }> = {
  sade: { label: "Sade", url: null, attribution: "", fillOpacity: 0.9 },
  rolyef: { label: "Rölyef", url: `${ESRI}/Elevation/World_Hillshade_Dark/MapServer/tile/{z}/{y}/{x}`, attribution: "Rölyef: Esri World Hillshade", fillOpacity: 0.62 },
  uydu: { label: "Uydu", url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, attribution: "Uydu: Esri, Maxar, Earthstar Geographics", fillOpacity: 0.3 },
};

export const LAYERS: Record<LayerId, { label: string; unit: string; min: number; max: number; colors: string[]; value: (p: Province, c?: Current) => number | null }> = {
  temp: { label: "Anlık sıcaklık", unit: "°C", min: -15, max: 40, colors: ["#2c7bb6", "#abd9e9", "#ffffbf", "#fdae61", "#d7191c"], value: (_, c) => c?.temp ?? null },
  feels: { label: "Hissedilen", unit: "°C", min: -20, max: 42, colors: ["#2c7bb6", "#abd9e9", "#ffffbf", "#fdae61", "#d7191c"], value: (_, c) => c?.feels ?? null },
  humidity: { label: "Nem", unit: "%", min: 20, max: 100, colors: ["#f6e8c3", "#c7eae5", "#5ab4ac", "#01665e"], value: (_, c) => c?.humidity ?? null },
  water: { label: "Su dengesi (yağış − ET₀)", unit: "mm/yıl", min: -900, max: 900, colors: ["#8c510a", "#d8b365", "#f5f5f5", "#5ab4ac", "#01665e"], value: (p) => (p.climate?.now.annualEt0 == null ? null : p.climate.now.annualPrecip - p.climate.now.annualEt0) },
  warming: { label: "2050'de ısınma", unit: "°C", min: 0, max: 3, colors: ["#fff5eb", "#fdbe85", "#fd8d3c", "#d94701", "#7f2704"], value: (p) => (p.climate ? +(p.climate.y2050.meanTemp - p.climate.now.meanTemp).toFixed(1) : null) },
};

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function colorFor(layer: LayerId, v: number | null) {
  if (v == null) return "#3a3f47";
  const { min, max, colors } = LAYERS[layer];
  const t = Math.min(1, Math.max(0, (v - min) / (max - min))) * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(t)), f = t - i;
  const a = hex(colors[i]), b = hex(colors[i + 1]);
  return `rgb(${a.map((x, k) => Math.round(x + (b[k] - x) * f)).join(",")})`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

interface Props { provinces: Province[]; agri: AgriData | null; current: Current[] | null; layer: LayerId; basemap: BasemapId; selected: number | null; onSelect: (id: number) => void }

export default function MapView({ provinces, agri, current, layer, basemap, selected, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const geo = useRef<L.GeoJSON | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const home = useRef<L.LatLngBounds | null>(null);
  const props = useRef({ provinces, agri, current, layer, basemap, selected, onSelect });
  props.current = { provinces, agri, current, layer, basemap, selected, onSelect };
  const tiles = useRef<L.TileLayer | null>(null);

  const style = (id: number): L.PathOptions => {
    const { provinces: ps, current: cs, layer: ly, selected: sel } = props.current;
    const p = ps[id];
    return { fillColor: colorFor(ly, LAYERS[ly].value(p, cs?.[id])), fillOpacity: BASEMAPS[props.current.basemap].fillOpacity, color: sel === id ? "#ffffff" : "#1b1f24", weight: sel === id ? 3 : 0.8 };
  };

  const tooltip = (id: number) => {
    const { provinces: ps, current: cs, agri: ag } = props.current;
    const p = ps[id], c = cs?.[id];
    const top = !ag ? "<span class=\"muted\">Tarım verisi yükleniyor…</span>" : specialties(ag, p.name, 3).map((s) => `${esc(s.name)} <b>%${s.share.toFixed(1)}</b>`).join("<br>");
    const w = c
      ? `<div class="tt-row"><b>${c.temp.toFixed(1)}°C</b> · ${weatherText(c.code)}</div>
         <div class="tt-grid"><span>Hissedilen</span><b>${c.feels.toFixed(1)}°C</b><span>Nem</span><b>%${c.humidity}</b><span>Rüzgâr</span><b>${c.wind} km/s</b><span>Yağış</span><b>${c.precip} mm</b></div>`
      : `<div class="tt-row">Hava verisi yükleniyor…</div>`;
    return `<div class="tt"><div class="tt-title">${esc(p.name)}</div>${w}<div class="tt-sub">Öne çıkan ürünler (Türkiye payı, TÜİK)</div>${top}<div class="tt-hint">Detay ve yapay zekâ kararı için tıklayın</div></div>`;
  };

  useEffect(() => {
    const map = L.map(el.current!, { zoomControl: true, attributionControl: true, minZoom: 5, maxZoom: 11, zoomSnap: 0.25 });
    map.attributionControl.setPrefix(false).addAttribution("Sınırlar: geoBoundaries / OSM · Hava: Open-Meteo · İklim: NASA POWER, Dünya Bankası CMIP6");
    let disposed = false; // StrictMode mounts twice: ignore the fetch of a removed map
    fetch(`${import.meta.env.BASE_URL}data/provinces.geojson`).then((r) => r.json()).then((fc) => {
      if (disposed) return;
      geo.current = L.geoJSON(fc, {
        style: (f) => style(f!.properties.id),
        onEachFeature: (f, layer) => {
          const id = f.properties.id as number;
          layer.bindTooltip(() => tooltip(id), { sticky: true, direction: "auto", className: "tt-wrap", opacity: 1 });
          layer.on({
            mouseover: (e) => (e.target as L.Path).setStyle({ weight: 2.5, color: "#ffffff" }).bringToFront(),
            mouseout: (e) => (e.target as L.Path).setStyle(style(id)),
            click: () => props.current.onSelect(id),
          });
        },
      }).addTo(map);
      home.current = geo.current.getBounds();
      map.fitBounds(home.current, { padding: [10, 10] });
    });
    mapRef.current = map;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current!);
    return () => { disposed = true; ro.disconnect(); map.remove(); };
  }, []);

  useEffect(() => {
    geo.current?.eachLayer((l) => {
      const path = l as L.Path & { feature: GeoJSON.Feature };
      path.setStyle(style(path.feature.properties!.id));
    });
  }, [current, layer, selected, basemap]);

  // Swap the base map tiles; without internet the map simply stays plain.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    tiles.current?.remove();
    tiles.current = null;
    const b = BASEMAPS[basemap];
    if (b.url) tiles.current = L.tileLayer(b.url, { attribution: b.attribution, maxZoom: 11, maxNativeZoom: 13 }).addTo(map);
  }, [basemap]);

  // Zoom to the selected province (from the map, the dropdown or a list); back to Türkiye when cleared.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !geo.current || !home.current) return;
    let target: L.LatLngBounds | null = null;
    geo.current.eachLayer((l) => {
      const f = (l as L.Polygon & { feature: GeoJSON.Feature }).feature;
      if (f.properties!.id === selected) target = (l as L.Polygon).getBounds();
    });
    map.flyToBounds(target ?? home.current, { padding: [40, 40], maxZoom: 7, duration: 0.6 });
  }, [selected]);

  const cfg = LAYERS[layer];
  return (
    <div className="map-wrap">
      <div ref={el} className="map" role="application" aria-label="Türkiye il haritası" />
      <div className="legend">
        <div className="legend-title">{cfg.label}</div>
        <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${cfg.colors.join(",")})` }} />
        <div className="legend-scale"><span>{cfg.min} {cfg.unit}</span><span>{cfg.max} {cfg.unit}</span></div>
      </div>
    </div>
  );
}
