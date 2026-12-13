import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useState, useRef } from "react";
import MapView from "./components/MapView";
import Panel from "./components/Panel";
import { PANEL_TABS, type PanelTab } from "./components/panelTabs";
import TurkeyOverview from "./components/TurkeyOverview";
import SettingsDialog, { loadSettings } from "./components/SettingsDialog";
import { currentWeather, forecast, hourly48, soil as fetchSoil, loadAgri, loadProvinces, type Current, type Live, type Province } from "./services/live";
import { FEATURES, RULES, type OperationType } from "./config/agriRules";
import { deriveDashboard } from "./modules/dashboard";
import { defaultCompareKeys } from "./modules/cropComparisonService";
import { BASE_SCENARIO, type Scenario } from "./modules/climateScenarioService";
import type { HourWeather } from "./modules/agriRiskService";
import type { DayWeather, Soil } from "./engine/engine";
import { KpiStrip } from "./components/DecisionModules";
import DemoBar from "./components/DemoBar";
import { ImportGap } from "./components/LocalAgri";
import type { AgriData } from "./engine/planting";
import { buildAllProfiles, selectionReducer } from "./domain/profile";
import { LEVEL_LABEL } from "./domain/suitability";
import { Top4Strip } from "./components/ProductViews";
import ProductPicker from "./components/ProductPicker";
import LayerInfo from "./components/LayerInfo";
import Assistant from "./components/Assistant";
import { buildChatContext, withMentions } from "./ai/context";
import { DESKTOP_KEY, desktopAI, setActiveModel, type AiStatus } from "./ai/bridge";
import { cropColor, cropScoreRange, GROUP_COLORS, groupShares, legendFor, NO_DATA, scale, shareToT, WEATHER, weatherColor, type LayerId, type ProductSelection, type WeatherLayerId } from "./map/layers";
import "./App.css";

export default function App() {
  const [provinces, setProvinces] = useState<Province[] | null>(null);
  const [weather, setWeather] = useState<Live<Current[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [layer, setLayer] = useState<LayerId>("water"); // opens on the water balance: the problem the app solves, at a glance
  const [productSel, setProductSel] = useState<ProductSelection | null>(null);
  const [settings, setSettings] = useState(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [agri, setAgri] = useState<AgriData | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTab, setAiTab] = useState<"plan" | "chat">("plan");
  // Desktop: the main process holds the Groq API key; test it once at start.
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  useEffect(() => { desktopAI()?.test().then(setAiStatus); }, []);
  useEffect(() => setActiveModel(aiStatus?.model), [aiStatus]);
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
  // Decision modules: comparison set, what-if scenario, operation type, province forecasts, panel tab.
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const pendingCompare = useRef<string[] | null>(null); // set by the demo before the province switch lands
  useEffect(() => { setCompareKeys(pendingCompare.current ?? defaultCompareKeys(profile)); pendingCompare.current = null; }, [profile]);
  const [scenario, setScenarioNow] = useState<Scenario>(BASE_SCENARIO);
  const [scenarioDebounced, setScenarioDebounced] = useState<Scenario>(BASE_SCENARIO);
  useEffect(() => { const t = setTimeout(() => setScenarioDebounced(scenario), RULES.scenario.debounceMs); return () => clearTimeout(t); }, [scenario]);
  const [operation, setOperation] = useState<OperationType>("ilaclama");
  const [panelTab, setPanelTab] = useState<PanelTab>("urunler");
  // Forecasts are stored with the province they belong to, so a stale one is never shown for another province.
  const [fc, setFc] = useState<{ id: number; days: DayWeather[] } | null>(null);
  const [hr, setHr] = useState<{ id: number; hours: HourWeather[] } | null>(null);
  const [sl, setSl] = useState<{ id: number; soil: Soil } | null>(null);
  useEffect(() => {
    if (selected == null || selected < 0 || !provinces) return;
    const p = provinces[selected];
    forecast(p).then((f) => setFc({ id: selected, days: f.data.days })).catch(() => setFc(null));
    hourly48(p).then((h) => setHr({ id: selected, hours: h.data })).catch(() => setHr(null));
    fetchSoil(p).then((s) => setSl({ id: selected, soil: s }));
  }, [selected, provinces]);
  const days = fc?.id === selected ? fc.days : null;
  const hours = hr?.id === selected ? hr.hours : null;
  const soilNow = sl?.id === selected ? sl.soil : null;
  const sortedNames = useMemo(() => (provinces ?? []).map((p) => p.name).sort((a, b) => a.localeCompare(b, "tr")), [provinces]);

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

  const dashboardRaw = useMemo(() => deriveDashboard({
    agri, province: selected != null && selected >= 0 && provinces ? provinces[selected] : null, productKey: sel.product, compareKeys,
    scenario: scenarioDebounced, days, hours, operation, soil: soilNow, weather: selected != null && weather ? weather.data[selected] ?? null : null, weatherCached: weather?.cached,
  }), [agri, provinces, selected, sel.product, compareKeys, scenarioDebounced, days, hours, operation, soilNow, weather]);
  const dashboard = useDeferredValue(dashboardRaw); // keeps slider dragging smooth

  // Presentation (dark) mode and the jury demo guide.
  const [dark, setDark] = useState(() => localStorage.getItem("ab-theme") === "dark");
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; localStorage.setItem("ab-theme", dark ? "dark" : "light"); }, [dark]);
  const [demo, setDemo] = useState<number | null>(null);
  const demoStep = (i: number) => {
    setDemo(i);
    const van = provinces?.findIndex((p) => p.name === "Van") ?? -1;
    if (i === 0) { setSelected(null); setLayer("water"); setScenarioNow(BASE_SCENARIO); }
    if (i === 1) { if (van >= 0) setSelected(van); setLayer("temp"); setPanelTab("urunler"); setScenarioNow(BASE_SCENARIO); }
    if (i === 2) {
      const keys = ["arpa", "bugday", "sekerpancari"];
      if (sel.province === "Van") setCompareKeys(keys); else { pendingCompare.current = keys; if (van >= 0) setSelected(van); }
      dispatch({ type: "product", product: "sekerpancari" }); // after the province action in the same batch, so it is kept
      setPanelTab("urunler"); setScenarioNow(BASE_SCENARIO);
    }
    if (i === 3) { setPanelTab("su"); setScenarioNow({ ...RULES.scenario.demo }); setTimeout(() => document.getElementById("senaryo")?.scrollIntoView({ behavior: "smooth" }), 300); }
    if (i === 4) { setPanelTab("su"); setTimeout(() => document.getElementById("su")?.scrollIntoView({ behavior: "smooth" }), 300); }
  };

  // What the AI chat sees: the same things the user sees.
  const aiContext = buildChatContext({
    layerLabel: layer === "urun" ? legend.title : WEATHER[layer as WeatherLayerId]?.label,
    province: selected != null && provinces ? provinces[selected] : null,
    profile, productKey: sel.product,
    weather: selected != null && weather ? weather.data[selected] ?? null : null, weatherCached: weather?.cached,
  });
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
          <ProductPicker agri={agri} value={productSel} active={layer === "urun"} onPick={pickProduct} onClear={() => { setLayer(lastWeather.current); setProductSel(null); }} />
        </nav>
        <div className="top-right">
          {/* Türkiye view only: the "Su, Risk & 2050" tab sits here; with a province selected it lives in the panel tabs (same panelTab state). */}
          {selected == null && <button className={"ghost" + (panelTab === "su" ? " active-demo" : "")} aria-pressed={panelTab === "su"}
            onClick={() => { const on = panelTab !== "su"; setPanelTab(on ? "su" : "urunler"); if (on) setLayer("water"); }}>{PANEL_TABS[1][1]}</button>}
          <button className={`ai-btn ${aiOpen ? "active" : ""}`} onClick={() => setAiOpen(!aiOpen)} title={aiKey ? `Groq bağlı · ${aiStatus?.model ?? ""}` : "Groq bağlı değil"}>🤖 Yapay zekâ <i className={`dot ${aiKey ? "on" : "off"}`} /></button>
          {weather && <span className={`live ${weather.cached ? "cached" : ""}`} title="Open-Meteo"><span className="lbl2">{weather.cached ? "Önbellek" : "Canlı"} · </span> {new Date(weather.fetchedAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</span>}
          {FEATURES.demoMode && <button className={"ghost" + (demo != null ? " active-demo" : "")} onClick={() => (demo == null ? demoStep(0) : setDemo(null))} aria-pressed={demo != null} title="Jüri demo rehberi" aria-label="Demo">🎬<span className="lbl"> Demo</span></button>}
          {FEATURES.darkMode && <button className="ghost" onClick={() => setDark(!dark)} aria-pressed={dark} title="Koyu / sunum modu" aria-label="Sunum modu">{dark ? "☀️" : "🌙"}<span className="lbl"> Sunum</span></button>}
          <button className="ghost" onClick={() => setSettingsOpen(true)} aria-label="Ayarlar">⚙️</button>
        </div>
      </header>

      {error && <p className="error banner" role="alert">{error}</p>}

      <main className={`main ${selected != null ? "with-panel" : ""} ${aiOpen ? "ai-open" : ""}`}>
        <div className="mapcol">
          {provinces ? (
            <>{FEATURES.kpiStrip && dashboard.kpis && sel.province && <KpiStrip kpis={dashboard.kpis} province={sel.province} scenario={scenarioDebounced} highlight={demo === 4} />}
            <MapView provinces={provinces} current={weather?.data ?? null} fill={fill} legend={legend} tooltipLines={tooltipLines} selected={selected} onSelect={setSelected} /></>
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
            profile={profile} product={sel.product} onSelectProduct={(k) => dispatch({ type: "product", product: k })} onPlan={openPlan} layerInfo={layerInfo} onClose={() => setSelected(null)}
            modules={{ dashboard, tab: panelTab, onTab: setPanelTab, compareKeys, onCompareKeys: setCompareKeys, scenario, onScenario: setScenarioNow, operation, onOperation: setOperation }} />
        ) : (
          <aside className="panel intro">
            <h2>Türkiye tarım haritası</h2>
            {panelTab === "su" && <TurkeyOverview provinces={provinces ?? []} onSelect={(n) => setSelected(provinces!.findIndex((p) => p.name === n))} />}
            <p>Bir il seçin: o ilde en çok ne üretildiğini, neyin yetişip yetişmediğini ve ne zaman ekilip hasat edildiğini görün. Üstteki <b>Ürünler</b> menüsüyle bir ürünün hangi illerde yetiştiğini haritada görebilirsiniz.</p>
            {layerInfo}
            {agri && panelTab !== "su" && <section className="card"><ImportGap agri={agri} /></section>} {/* the import table is not part of the water / risk / 2050 view */}
            <p className="muted small">Kaynaklar: TÜİK, Open-Meteo, NASA POWER, Dünya Bankası, ISRIC SoilGrids, FAO, geoBoundaries/OSM, Esri.</p>
          </aside>
        )}
        <Assistant open={aiOpen} onClose={() => setAiOpen(false)} apiKey={aiKey} agri={agri} profile={profile} product={sel.product}
          tab={aiTab} onTab={setAiTab} context={(texts) => ({ ...(provinces && agri ? withMentions(aiContext, texts, { provinces, profiles, weather: weather?.data ?? null, weatherCached: weather?.cached }, agri.catalog) : aiContext), ...(FEATURES.aiAdvisor ? dashboard.advisor : {}) })} onOpenSettings={() => setSettingsOpen(true)}
          provinceNames={sortedNames} onProvince={(n) => setSelected(provinces!.findIndex((p) => p.name === n))} />
      </main>
      {demo != null && <DemoBar step={demo} onStep={(i) => i >= 0 && demoStep(i)} onClose={() => { setDemo(null); setScenarioNow(BASE_SCENARIO); }} />}
      <SettingsDialog open={settingsOpen} value={settings} aiStatus={aiStatus} onAiStatus={setAiStatus} onClose={(s) => { setSettings(s); setSettingsOpen(false); }} />
    </div>
  );
}
