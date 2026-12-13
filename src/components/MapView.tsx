// Leaflet map of the 81 provinces over satellite imagery. Colours, legend and tooltip line come from the caller
// (see map/layers.ts), so the map knows nothing about weather or crops.
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Legend } from "../map/layers";
import { weatherText, type Current, type Province } from "../services/live";

const SATELLITE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

interface Props {
  provinces: Province[];
  current: Current[] | null;
  fill: (id: number) => string;
  legend: Legend;
  tooltipLines: (id: number) => string[]; // plain-text lines for the active layer
  selected: number | null;
  onSelect: (id: number) => void;
}

export default function MapView({ provinces, current, fill, legend, tooltipLines, selected, onSelect }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const geo = useRef<L.GeoJSON | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const home = useRef<L.LatLngBounds | null>(null);
  const props = useRef({ provinces, current, fill, tooltipLines, selected, onSelect });
  props.current = { provinces, current, fill, tooltipLines, selected, onSelect };

  const style = (id: number): L.PathOptions => {
    const sel = props.current.selected === id;
    const any = props.current.selected != null;
    // Selected province: bright amber outline over a dark halo-like weight; others fade slightly so it stands out.
    return { fillColor: props.current.fill(id), fillOpacity: sel ? 0.85 : any ? 0.55 : 0.72, color: sel ? "#ffb300" : "#ffffff", weight: sel ? 4.5 : 0.9, opacity: 1 };
  };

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
    L.tileLayer(SATELLITE, { attribution: "© Esri, Maxar, Earthstar Geographics", maxZoom: 11, maxNativeZoom: 13 }).addTo(map);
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

  return (
    <div className="map-wrap">
      <div ref={el} className="map" role="application" aria-label="Türkiye il haritası" />
      <div className="legend">
        <div className="legend-title">{legend.title}</div>
        <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${legend.colors.join(",")})` }} />
        <div className="legend-scale"><span>{legend.left}</span><span>{legend.right}</span></div>
        {legend.note && <div className="legend-note">{legend.note}</div>}
      </div>
    </div>
  );
}
