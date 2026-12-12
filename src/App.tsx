import { useEffect, useState } from "react";
import MapView, { LAYERS, type LayerId } from "./components/MapView";
import Panel from "./components/Panel";
import SettingsDialog, { loadSettings } from "./components/SettingsDialog";
import { currentWeather, loadAgri, loadProvinces, type Current, type Live, type Province } from "./services/live";
import { ImportGap } from "./components/LocalAgri";
import type { AgriData } from "./engine/planting";
import "./App.css";

export default function App() {
  const [provinces, setProvinces] = useState<Province[] | null>(null);
  const [weather, setWeather] = useState<Live<Current[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [layer, setLayer] = useState<LayerId>("temp");
  const [selected, setSelected] = useState<number | null>(null);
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

  const hottest = weather && provinces ? provinces.map((p, i) => ({ p, c: weather.data[i] })).sort((a, b) => b.c.temp - a.c.temp) : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo">🧠</span><div><h1>AGRI BRAIN</h1><p>Yapay zekâ ile iklime dayanıklı tarım · Türkiye</p></div></div>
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
        {provinces ? (
          <MapView provinces={provinces} agri={agri} current={weather?.data ?? null} layer={layer} selected={selected} onSelect={setSelected} />
        ) : <div className="loading">Harita yükleniyor…</div>}
        {provinces && selected != null && !provinces[selected].climate ? (
          <aside className="panel">
            <div className="panel-head"><h2>{provinces[selected].name}</h2><button className="icon-btn" onClick={() => setSelected(null)} aria-label="Paneli kapat">✕</button></div>
            <p className="card">İklim verisi (NASA POWER geçmiş ve CMIP6 2050 projeksiyonu) hazırlanıyor. Ürün önerileri ve AGRI BRAIN kararları veri gelince açılacak.</p>
          </aside>
        ) : provinces && selected != null ? (
          <Panel province={{ ...provinces[selected], climate: provinces[selected].climate! }} current={weather?.data[selected] ?? null} settings={settings} agri={agri} onClose={() => setSelected(null)} />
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
