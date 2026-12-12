import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import MapView from "./components/MapView";
import Panel from "./components/Panel";
import SettingsDialog, { loadSettings } from "./components/SettingsDialog";
import { currentWeather, loadAgri, loadProvinces, type Current, type Live, type Province } from "./services/live";
import { ImportGap } from "./components/LocalAgri";
import type { AgriData } from "./engine/planting";
import { buildAllProfiles, selectionReducer } from "./domain/profile";
import { LEVEL_LABEL } from "./domain/suitability";
import { Top4Strip } from "./components/ProductViews";
import ProductPicker from "./components/ProductPicker";
import LayerInfo from "./components/LayerInfo";
import Assistant from "./components/Assistant";
import { DESKTOP_KEY, desktopAI, type AiStatus } from "./ai/bridge";
import { cropColor, cropScoreRange, GROUP_COLORS, groupShares, legendFor, NO_DATA, scale, shareToT, WEATHER, weatherColor, type LayerId, type ProductSelection, type WeatherLayerId } from "./map/layers";
import "./App.css";

export default function App() {
  const [provinces, setProvinces] = useState<Province[] | null>(null);
  const [weather, setWeather] = useState<Live<Current[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [layer, setLayer] = useState<LayerId>("temp");
  const [productSel, setProductSel] = useState<ProductSelection | null>(null);
  const [settings, setSettings] = useState(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [agri, setAgri] = useState<AgriData | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTab, setAiTab] = useState<"plan" | "chat">("plan");
  // Desktop: the main process holds the Claude credential; test it once at start.
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  useEffect(() => { desktopAI()?.test().then(setAiStatus); }, []);
  const aiKey = aiStatus?.connected ? DESKTOP_KEY : settings.apiKey;
  const aiSettings = { ...settings, apiKey: aiKey };

  useEffect(() => { loadAgri().then(setAgri).catch((e) => setError(`Tarım verisi yüklenemedi: ${e.message}`)); }, []);
  useEffect(() => { loadProvinces().then((d) => setProvinces(d.provinces)).catch((e) => setError(`İl verisi yüklenemedi: ${e.message}`)); }, []);
  useEffect(() => {
    if (!provinces) return;
    const load = () => currentWeather(provinces).then(setWeather).catch((e) => setError(`Canlı hava verisi alınamadı: ${e.message}`));
    load();
    const t = setInterval(load, 10 * 60 * 1000); // Open-Meteo updates hourly; refresh every 10 min
    return () => clearInterval(t);
  }, [provinces]);

  // Every province's crop profile, computed once: drives the product map colours and the panels.
  const profiles = useMemo(() => (agri && provinces ? buildAllProfiles(agri, provinces) : {}), [agri, provinces]);

  // One selection state: picking a province (map, list or dropdown) resets the product to its largest crop.
  const [sel, dispatch] = useReducer(selectionReducer, { province: null, product: null });
  const profile = sel.province ? profiles[sel.province] ?? null : null;
  const selected = provinces && sel.province ? provinces.findIndex((p) => p.name === sel.province) : null;
  const setSelected = useCallback((id: number | null) => {
    const name = id == null || !provinces ? null : provinces[id].name;
    dispatch({ type: "province", province: name, profile: name ? profiles[name] ?? null : null });
  }, [provinces, profiles]);
  useEffect(() => { if (profile && !sel.product) dispatch({ type: "product", product: profile.top4Products[0] }); }, [profile, sel.product]);
  const sortedNames = useMemo(() => (provinces ?? []).map((p) => p.name).sort((a, b) => a.localeCompare(b, "tr")), [provinces]);

  // Picking a single crop on the map also selects it in the panels.
  const pickProduct = (s: ProductSelection) => {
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
    if (layer !== "urun") return weatherColor(layer, WEATHER[layer].value(p, weather?.data[id]));
    if (!productSel) return NO_DATA;
    if (productSel.kind === "group") return scale(GROUP_COLORS, shareToT(shares?.[p.name] ?? 0, maxShare));
    return cropColor(profiles[p.name], productSel.key, range);
  }, [provinces, layer, weather, productSel, shares, maxShare, profiles, range]);
  const tooltipLines = useCallback((id: number): string[] => {
    if (!provinces || !agri) return [];
    const name = provinces[id].name;
    const pr = profiles[name];
    if (layer === "urun" && productSel?.kind === "group") return [`${agri.groups.find((g) => g.key === productSel.key)!.name}: Türkiye üretiminin %${(shares?.[name] ?? 0).toFixed(1)}'i`];
    if (layer === "urun" && productSel?.kind === "crop") {
      const s = pr?.productSuitabilityMap[productSel.key];
      return s ? [`${s.crop.name}: ${s.status === "YESIL" ? `yetişir · ${LEVEL_LABEL[s.suitabilityLevel]}` : "yetişmez"}`] : [];
    }
    return pr ? ["En çok üretilen: " + pr.top4Products.slice(0, 3).map((k) => pr.productSuitabilityMap[k].crop.name).join(", ")] : [];
  }, [provinces, agri, profiles, layer, productSel, shares]);
  const legend = legendFor(layer, productSel, agri);

  // What the AI chat sees: the same things the user sees.
  const aiContext = {
    haritaKatmani: layer === "urun" ? legend.title : WEATHER[layer as WeatherLayerId]?.label,
    seciliIl: profile ? {
      il: profile.ilId, kisTipi: profile.regime,
      enCokUretilen: profile.top4Products.map((k) => ({ urun: profile.productSuitabilityMap[k].crop.name, ton: Math.round(profile.productSuitabilityMap[k].localTon) })),
      yetisir: profile.green.slice(0, 12).map((k) => profile.productSuitabilityMap[k].crop.name),
      yetismez: profile.red.map((k) => profile.productSuitabilityMap[k].crop.name),
    } : null,
    seciliUrun: profile && sel.product ? (() => { const p = profile.productSuitabilityMap[sel.product!]; return { urun: p.crop.name, durum: p.status === "YESIL" ? "yetişir" : "yetişmez", seviye: p.suitabilityLevel, gerekce: p.reason, ekim: p.calendar.plantingPeriod, hasat: p.calendar.harvestPeriod, su: p.waterBalance.status }; })() : null,
    anlikHava: selected != null && weather ? weather.data[selected] : null,
  };
  const openPlan = (key?: string) => { if (key) dispatch({ type: "product", product: key }); setAiTab("plan"); setAiOpen(true); };

  const layerInfo = provinces && <LayerInfo layer={layer} product={productSel} provinces={provinces} current={weather?.data ?? null} agri={agri} profiles={profiles} selected={selected} onSelect={setSelected} />;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo">🧠</span><div><h1>AGRI BRAIN</h1><p>Yapay zekâ ile tarım planlama · Türkiye</p></div></div>
        <label className="ilsec">İl
          <select value={sel.province ?? ""} onChange={(e) => setSelected(e.target.value ? provinces!.findIndex((p) => p.name === e.target.value) : null)}>
            <option value="">Türkiye geneli</option>
            {sortedNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <nav className="layers" aria-label="Harita katmanı">
          {(Object.keys(WEATHER) as WeatherLayerId[]).map((k) => (
            <button key={k} className={layer === k ? "active" : ""} onClick={() => setLayer(k)} aria-pressed={layer === k}>{WEATHER[k].label}</button>
          ))}
          <ProductPicker agri={agri} value={productSel} active={layer === "urun"} onPick={pickProduct} />
        </nav>
        <div className="top-right">
          <button className={`ai-btn ${aiOpen ? "active" : ""}`} onClick={() => setAiOpen(!aiOpen)} title={aiKey ? "Claude bağlı" : "Claude bağlı değil"}>🤖 Yapay zekâ <i className={`dot ${aiKey ? "on" : "off"}`} /></button>
          {weather && <span className={`live ${weather.cached ? "cached" : ""}`} title="Open-Meteo">{weather.cached ? "Önbellek" : "Canlı"} · {new Date(weather.fetchedAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</span>}
          <button className="ghost" onClick={() => setSettingsOpen(true)} aria-label="Ayarlar">⚙️</button>
        </div>
      </header>

      {error && <p className="error banner" role="alert">{error}</p>}

      <main className={`main ${selected != null ? "with-panel" : ""}`}>
        <div className="mapcol">
          {provinces ? (
            <MapView provinces={provinces} current={weather?.data ?? null} fill={fill} legend={legend} tooltipLines={tooltipLines} selected={selected} onSelect={setSelected} />
          ) : <div className="loading">Harita yükleniyor…</div>}
          {profile && <Top4Strip profile={profile} selected={sel.product} onSelect={(k) => dispatch({ type: "product", product: k })} />}
        </div>
        {provinces && selected != null && !provinces[selected].climate ? (
          <aside className="panel">
            <div className="panel-head"><h2>{provinces[selected].name}</h2><button className="icon-btn" onClick={() => setSelected(null)} aria-label="Paneli kapat">✕</button></div>
            <p className="card">İklim verisi hazırlanıyor.</p>
          </aside>
        ) : provinces && selected != null ? (
          <Panel province={{ ...provinces[selected], climate: provinces[selected].climate! }} current={weather?.data[selected] ?? null} settings={aiSettings} agri={agri}
            profile={profile} product={sel.product} onSelectProduct={(k) => dispatch({ type: "product", product: k })} onPlan={openPlan} layerInfo={layerInfo} onClose={() => setSelected(null)} />
        ) : (
          <aside className="panel intro">
            <h2>Türkiye tarım haritası</h2>
            <p>Bir il seçin: o ilde en çok ne üretildiğini, neyin yetişip yetişmediğini ve ne zaman ekilip hasat edildiğini görün. Üstteki <b>Ürünler</b> menüsüyle bir ürünün hangi illerde yetiştiğini haritada görebilirsiniz.</p>
            {layerInfo}
            {agri && <section className="card"><ImportGap agri={agri} /></section>}
            <p className="muted small">Kaynaklar: TÜİK, Open-Meteo, NASA POWER, Dünya Bankası, ISRIC SoilGrids, FAO, geoBoundaries/OSM, Esri.</p>
          </aside>
        )}
        <Assistant open={aiOpen} onClose={() => setAiOpen(false)} apiKey={aiKey} agri={agri} profile={profile} product={sel.product}
          tab={aiTab} onTab={setAiTab} context={aiContext} onOpenSettings={() => setSettingsOpen(true)} />
      </main>
      <SettingsDialog open={settingsOpen} value={settings} aiStatus={aiStatus} onAiStatus={setAiStatus} onClose={(s) => { setSettings(s); setSettingsOpen(false); }} />
    </div>
  );
}
