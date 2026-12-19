// Leaflet map of the 81 provinces over satellite imagery, with the selected province's districts drawn on top. Colours, legend and tooltip line come from the caller
// (see map/layers.ts), so the map knows nothing about weather or crops.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Legend } from "../map/layers";
import { weatherText, type Current, type DistrictFeature, type Province } from "../services/live";
import { storeGet, storeSet } from "../services/store";

const SATELLITE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
// Open-licence base shipped with the app: NASA Blue Marble (public domain), zoom 5–8 (scripts/fetch-basemap.mjs).
// It always sits underneath, so the map still has imagery offline or when the Esri layer is switched off.
const BLUE_MARBLE = `${import.meta.env.BASE_URL}tiles/bluemarble/{z}/{x}/{y}.jpg`;
export type Basemap = "esri" | "nasa";
const BASEMAP_LABEL: Record<Basemap, { label: string; title: string }> = {
  esri: { label: "Detaylı uydu", title: "Esri World Imagery: yüksek çözünürlük, internet gerekir; ticari kullanım için Esri lisansı gerekir" },
  nasa: { label: "Açık lisans", title: "NASA Blue Marble: kamu malı, uygulamayla birlikte gelir, internetsiz çalışır (500 m çözünürlük)" },
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

interface Props {
  provinces: Province[];
  current: Current[] | null;
  fill: (id: number) => string;
  legend: Legend;
  tooltipLines: (id: number) => string[]; // plain-text lines for the active layer
  selected: number | null;
  onSelect: (id: number) => void;
  // Districts of the selected province (null: none shown). Fill null = transparent (province colour shows through).
  districts?: DistrictFeature[] | null;
  districtFill?: (id: number) => string | null;
  districtCurrent?: (id: number) => Current | null;
  selectedDistrict?: number | null;
  onDistrict?: (id: number) => void;
}

export default function MapView({ provinces, current, fill, legend, tooltipLines, selected, onSelect, districts = null, districtFill, districtCurrent, selectedDistrict = null, onDistrict }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const geo = useRef<L.GeoJSON | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const home = useRef<L.LatLngBounds | null>(null);
  const dLayer = useRef<L.GeoJSON | null>(null);
  const esri = useRef<L.TileLayer | null>(null);
  const [basemap, setBasemap] = useState<Basemap>(() => (storeGet("ab-basemap") === "nasa" ? "nasa" : "esri"));
  const props = useRef({ provinces, current, fill, tooltipLines, selected, onSelect, districtFill, districtCurrent, selectedDistrict, onDistrict });
  // Latest props for Leaflet's callbacks; a layout effect runs before every effect below, so they never see stale ones.
  useLayoutEffect(() => { props.current = { provinces, current, fill, tooltipLines, selected, onSelect, districtFill, districtCurrent, selectedDistrict, onDistrict }; });

  const style = (id: number): L.PathOptions => {
    const sel = props.current.selected === id;
    const any = props.current.selected != null;
    // Selected province: bright amber outline over a dark halo-like weight; others fade slightly so it stands out.
    return { fillColor: props.current.fill(id), fillOpacity: sel ? 0.85 : any ? 0.55 : 0.72, color: sel ? "#ffb300" : "#ffffff", weight: sel ? 4.5 : 0.9, opacity: 1 };
  };

  const dStyle = (id: number): L.PathOptions => {
    const sel = props.current.selectedDistrict === id, c = props.current.districtFill?.(id) ?? null;
    return { fillColor: c ?? "#000000", fillOpacity: c ? (sel ? 0.9 : 0.78) : sel ? 0.15 : 0, color: sel ? "#ffb300" : "#ffffff", weight: sel ? 3.5 : 1, opacity: sel ? 1 : 0.85, dashArray: sel ? undefined : "3 3" };
  };
  const weatherHtml = (c: Current | null | undefined) => c
    ? `<div class="tt-row"><b>${c.temp.toFixed(1)}°C</b> · ${weatherText(c.code)}</div>
       <div class="tt-grid"><span>Hissedilen</span><b>${c.feels.toFixed(1)}°C</b><span>Nem</span><b>%${c.humidity}</b><span>Rüzgâr</span><b>${c.wind} km/s</b><span>Yağış</span><b>${c.precip} mm</b></div>`
    : `<div class="tt-row">Hava verisi yükleniyor…</div>`;
  const dTooltip = (f: DistrictFeature) =>
    `<div class="tt"><div class="tt-title">${esc(f.properties.name)} <span class="tt-sub-title">${esc(f.properties.province)}</span></div>${weatherHtml(props.current.districtCurrent?.(f.properties.id))}<div class="tt-hint">İlçenin 10 yıllık iklimi için tıklayın</div></div>`;

  const tooltip = (id: number) => {
    const { provinces: ps, current: cs, tooltipLines: lines } = props.current;
    const p = ps[id], c = cs?.[id];
    const w = c
      ? `<div class="tt-row"><b>${c.temp.toFixed(1)}°C</b> · ${weatherText(c.code)}</div>
         <div class="tt-grid"><span>Hissedilen</span><b>${c.feels.toFixed(1)}°C</b><span>Nem</span><b>%${c.humidity}</b><span>Rüzgâr</span><b>${c.wind} km/s</b><span>Yağış</span><b>${c.precip} mm</b></div>`
      : `<div class="tt-row">Hava verisi yükleniyor…</div>`;
    const extra = lines(id).map(esc);
    return `<div class="tt"><div class="tt-title">${esc(p.name)}</div>${w}${extra.length ? `<div class="tt-sub">${extra.join("<br>")}</div>` : ""}<div class="tt-hint">Ayrıntı için tıklayın</div></div>`;
  };

  useEffect(() => {
    const map = L.map(el.current!, { zoomControl: true, attributionControl: true, minZoom: 5, maxZoom: 11, zoomSnap: 0.25 });
    // Only the tile provider's required credit stays on the map (small, transparent: .leaflet-control-attribution in App.css).
    // The data sources (geoBoundaries/OSM, Open-Meteo, NASA POWER, TÜİK) are credited in the "Kaynaklar" line under the map.
    map.attributionControl.setPrefix(false);
    L.tileLayer(BLUE_MARBLE, { attribution: "NASA Blue Marble", maxZoom: 11, maxNativeZoom: 8, minNativeZoom: 5, bounds: L.latLngBounds([28, 16], [50, 54]) }).addTo(map);
    esri.current = L.tileLayer(SATELLITE, { attribution: "© Esri, Maxar, Earthstar Geographics", maxZoom: 11, maxNativeZoom: 13 });
    let disposed = false; // StrictMode mounts twice: ignore the fetch of a removed map
    fetch(`${import.meta.env.BASE_URL}data/provinces.geojson`).then((r) => r.json()).then((fc) => {
      if (disposed) return;
      geo.current = L.geoJSON(fc, {
        style: (f) => style(f!.properties.id),
        onEachFeature: (f, layer) => {
          const id = f.properties.id as number;
          layer.bindTooltip(() => tooltip(id), { sticky: true, direction: "auto", className: "tt-wrap", opacity: 1 });
          layer.on({
            mouseover: (e) => (e.target as L.Path).setStyle({ weight: 3, color: "#111111" }).bringToFront(),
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
  }, [fill, selected]);

  // Esri imagery on top of the bundled NASA base, or off (licence-free, fully offline).
  useEffect(() => {
    const map = mapRef.current, layer = esri.current;
    if (!map || !layer) return;
    if (basemap === "esri") layer.addTo(map); else layer.remove();
    storeSet("ab-basemap", basemap);
  }, [basemap]);

  // District layer: rebuilt when the province (and so its district list) changes.
  useEffect(() => {
    const map = mapRef.current;
    dLayer.current?.remove(); dLayer.current = null;
    if (!map || !districts?.length) return;
    dLayer.current = L.geoJSON({ type: "FeatureCollection", features: districts } as GeoJSON.FeatureCollection, {
      style: (f) => dStyle(f!.properties.id),
      onEachFeature: (f, layer) => {
        const id = f.properties.id as number;
        layer.bindTooltip(() => dTooltip(f as DistrictFeature), { sticky: true, direction: "auto", className: "tt-wrap", opacity: 1 });
        layer.on({
          mouseover: (e) => (e.target as L.Path).setStyle({ weight: 2.5, color: "#111111", dashArray: undefined }).bringToFront(),
          mouseout: (e) => (e.target as L.Path).setStyle(dStyle(id)),
          click: () => props.current.onDistrict?.(id),
        });
      },
    }).addTo(map);
  }, [districts]);
  useEffect(() => {
    dLayer.current?.eachLayer((l) => { const p = l as L.Path & { feature: GeoJSON.Feature }; p.setStyle(dStyle(p.feature.properties!.id)); });
  }, [districtFill, selectedDistrict, districtCurrent]);
  // Zoom to the selected district; back to its province when the district is cleared.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !dLayer.current) return;
    let target: L.LatLngBounds | null = null;
    if (selectedDistrict != null) dLayer.current.eachLayer((l) => { if ((l as L.Polygon & { feature: GeoJSON.Feature }).feature.properties!.id === selectedDistrict) target = (l as L.Polygon).getBounds(); });
    else target = dLayer.current.getBounds();
    if (target) map.flyToBounds(target, { padding: [40, 40], maxZoom: selectedDistrict != null ? 9 : 7.5, duration: 0.6 });
  }, [selectedDistrict]);

  // Zoom to the selected province (from the map, the dropdown or a list); back to Türkiye when cleared.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !geo.current || !home.current) return;
    let target: L.LatLngBounds | null = null;
    geo.current.eachLayer((l) => {
      const f = (l as L.Polygon & { feature: GeoJSON.Feature }).feature;
      if (f.properties!.id === selected) target = (l as L.Polygon).getBounds();
    });
    map.flyToBounds(target ?? home.current, { padding: [40, 40], maxZoom: 7.5, duration: 0.6 });
  }, [selected]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" role="application" aria-label="Türkiye il haritası" />
      <div className="basemaps" role="group" aria-label="Harita altlığı">
        {(Object.keys(BASEMAP_LABEL) as Basemap[]).map((b) => (
          <button key={b} className={basemap === b ? "on" : ""} aria-pressed={basemap === b} title={BASEMAP_LABEL[b].title} onClick={() => setBasemap(b)}>{BASEMAP_LABEL[b].label}</button>
        ))}
      </div>
      <div className="legend">
        <div className="legend-title">{legend.title}</div>
        <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${legend.colors.join(",")})` }} />
        <div className="legend-scale"><span>{legend.left}</span><span>{legend.right}</span></div>
        {legend.note && <div className="legend-note">{legend.note}</div>}
      </div>
    </div>
  );
}
