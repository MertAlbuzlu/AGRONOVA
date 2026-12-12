import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import MapView, { BASEMAPS, LAYERS, type BasemapId, type LayerId } from "./components/MapView";
import Panel from "./components/Panel";
import SettingsDialog, { loadSettings } from "./components/SettingsDialog";
import { currentWeather, loadAgri, loadProvinces, type Current, type Live, type Province } from "./services/live";
import { ImportGap } from "./components/LocalAgri";
import type { AgriData } from "./engine/planting";
import { buildProvinceProfile, selectionReducer } from "./domain/profile";
import { Top4Strip } from "./components/ProductViews";
import "./App.css";

export default function App() {
  const [provinces, setProvinces] = useState<Province[] | null>(null);
  const [weather, setWeather] = useState<Live<Current[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [layer, setLayer] = useState<LayerId>("temp");
  const [basemap, setBasemap] = useState<BasemapId>("rolyef");
  const [settings, setSettings] = useState(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [agri, setAgri] = useState<AgriData | null>(null);

  useEffect(() => { loadAgri().then(setAgri).catch((e) => setError(`Tarım verisi yüklenemedi: ${e.message}`)); }, []);

  useEffect(() => {
    loadProvinces().then((d) => setProvinces(d.provinces)).catch((e) => setError(`İl verisi yüklenemedi: ${e.message}`));
  }, []);

  useEffect(() => {
    if (!provinces) return;
    const load = () => currentWeather(provinces).then(setWeather).catch((e) => setError(`Canlı hava verisi alınamadı: ${e.message}`));
    load();
    const t = setInterval(load, 10 * 60 * 1000); // Open-Meteo updates hourly; refresh every 10 min
    return () => clearInterval(t);
  }, [provinces]);

  // One selection state: picking a province (map, list or dropdown) resets the product to that province's best match.
  const [sel, dispatch] = useReducer(selectionReducer, { province: null, product: null });
  const profileFor = useCallback((name: string) => {
    const p = provinces?.find((x) => x.name === name);
    return agri && p?.climate ? buildProvinceProfile(agri, name, p.climate) : null;
  }, [agri, provinces]);
  const profile = useMemo(() => (sel.province ? profileFor(sel.province) : null), [sel.province, profileFor]);
  const selected = provinces && sel.province ? provinces.findIndex((p) => p.name === sel.province) : null;
  const setSelected = (id: number | null) => {
    const name = id == null || !provinces ? null : provinces[id].name;
    dispatch({ type: "province", province: name, profile: name ? profileFor(name) : null });
  };
  useEffect(() => { // data that arrives after the click still selects the best product
    if (profile && !sel.product) dispatch({ type: "product", product: profile.top4Products[0] });
  }, [profile, sel.product]);
  const sortedNames = useMemo(() => (provinces ?? []).map((p) => p.name).sort((a, b) => a.localeCompare(b, "tr")), [provinces]);

  const hottest = weather && provinces ? provinces.map((p, i) => ({ p, c: weather.data[i] })).sort((a, b) => b.c.temp - a.c.temp) : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo">🧠</span><div><h1>AGRI BRAIN</h1><p>Yapay zekâ ile iklime dayanıklı tarım · Türkiye</p></div></div>
        <label className="ilsec">İl seçimi
          <select value={sel.province ?? ""} onChange={(e) => setSelected(e.target.value ? provinces!.findIndex((p) => p.name === e.target.value) : null)}>
            <option value="">Türkiye geneli</option>
            {sortedNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <nav className="layers" aria-label="Harita katmanı">
          {(Object.keys(LAYERS) as LayerId[]).map((k) => (
            <button key={k} className={layer === k ? "active" : ""} onClick={() => setLayer(k)} aria-pressed={layer === k}>{LAYERS[k].label}</button>
          ))}
        </nav>
        <div className="top-right">
          {weather && <span className={`live ${weather.cached ? "cached" : ""}`} title="Open-Meteo">{weather.cached ? "Önbellek" : "Canlı"} · {new Date(weather.fetchedAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</span>}
          <button className="ghost" onClick={() => setSettingsOpen(true)}>⚙️ Ayarlar</button>
        </div>
      </header>

      {error && <p className="error banner" role="alert">{error}</p>}

      <main className={`main ${selected != null ? "with-panel" : ""}`}>
        <div className="mapcol">
          <nav className="basemaps" aria-label="Altlık harita">
            <span className="small muted">Altlık</span>
            {(Object.keys(BASEMAPS) as BasemapId[]).map((k) => (
              <button key={k} className={basemap === k ? "active" : ""} onClick={() => setBasemap(k)} aria-pressed={basemap === k}>{BASEMAPS[k].label}</button>
            ))}
          </nav>
          {provinces ? (
            <MapView provinces={provinces} agri={agri} current={weather?.data ?? null} layer={layer} basemap={basemap} selected={selected} onSelect={setSelected} />
          ) : <div className="loading">Harita yükleniyor…</div>}
          {profile && <Top4Strip profile={profile} selected={sel.product} onSelect={(k) => dispatch({ type: "product", product: k })} />}
        </div>
        {provinces && selected != null && !provinces[selected].climate ? (
          <aside className="panel">
            <div className="panel-head"><h2>{provinces[selected].name}</h2><button className="icon-btn" onClick={() => setSelected(null)} aria-label="Paneli kapat">✕</button></div>
            <p className="card">İklim verisi (NASA POWER geçmiş ve CMIP6 2050 projeksiyonu) hazırlanıyor. Ürün önerileri ve AGRI BRAIN kararları veri gelince açılacak.</p>
          </aside>
        ) : provinces && selected != null ? (
          <Panel province={{ ...provinces[selected], climate: provinces[selected].climate! }} current={weather?.data[selected] ?? null} settings={settings} agri={agri} profile={profile} product={sel.product} onSelectProduct={(k) => dispatch({ type: "product", product: k })} onClose={() => setSelected(null)} />
        ) : (
          hottest && (
            <aside className="panel intro">
              <h2>Türkiye canlı iklim haritası</h2>
              <p>81 ilin anlık hava durumu Open-Meteo'dan canlı alınır. Bir ilin üzerine gelince hava durumu ve TÜİK'e göre ilin öne çıkan ürünleri görünür. Tıklayınca ilde ne yetiştiğini, bu ay ne ekilebileceğini ve <b>AGRI BRAIN</b>'in sulama, gübre, verim ve 2050 kararlarını görürsünüz.</p>
              {agri && <ImportGap agri={agri} />}
              <h3>Şu an en sıcak 5 il</h3>
              <ol className="rank">{hottest.slice(0, 5).map(({ p, c }) => <li key={p.id}><button className="link" onClick={() => setSelected(p.id)}>{p.name}</button> <b>{c.temp.toFixed(1)}°C</b></li>)}</ol>
              <h3>Şu an en soğuk 5 il</h3>
              <ol className="rank">{hottest.slice(-5).reverse().map(({ p, c }) => <li key={p.id}><button className="link" onClick={() => setSelected(p.id)}>{p.name}</button> <b>{c.temp.toFixed(1)}°C</b></li>)}</ol>
              <p className="muted small">Kaynaklar: Open-Meteo (anlık hava ve tahmin), NASA POWER (2022–2025 iklim), Dünya Bankası CMIP6 SSP2-4.5 (2040–2059), ISRIC SoilGrids, geoBoundaries/OSM, FAO-56, FAO-33.</p>
            </aside>
          )
        )}
      </main>
      <SettingsDialog open={settingsOpen} value={settings} onClose={(s) => { setSettings(s); setSettingsOpen(false); }} />
    </div>
  );
}
