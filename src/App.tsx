import { useDeferredValue, useMemo } from "react";
import MapView from "./components/MapView";
import Panel from "./components/Panel";
import { PANEL_TABS } from "./components/panelTabs";
import TurkeyOverview from "./components/TurkeyOverview";
import FutureSwitch from "./components/FutureSwitch";
import SettingsDialog from "./components/SettingsDialog";
import { FEATURES } from "./config/agriRules";
import { deriveDashboard } from "./modules/dashboard";
import { BASE_SCENARIO } from "./modules/climateScenarioService";
import { KpiStrip } from "./components/DecisionModules";
import DemoBar from "./components/DemoBar";
import { ImportGap } from "./components/LocalAgri";
import { Top4Strip } from "./components/ProductViews";
import ProductPicker from "./components/ProductPicker";
import LayerInfo from "./components/LayerInfo";
import Assistant from "./components/Assistant";
import { buildChatContext, withMentions } from "./ai/context";
import { WEATHER, type WeatherLayerId } from "./map/layers";
import { useAiAssistant } from "./hooks/useAiAssistant";
import { useLiveData } from "./hooks/useLiveData";
import { useSelection } from "./hooks/useSelection";
import { useDecisionState } from "./hooks/useDecisionState";
import { usePlaceForecast } from "./hooks/usePlaceForecast";
import { useMapLayer } from "./hooks/useMapLayer";
import { useTheme } from "./hooks/useTheme";
import { useDemo } from "./hooks/useDemo";
import "./App.css";

export default function App() {
  // Hook order matters: it keeps the effects running in the order they always have.
  const { settings, setSettings, settingsOpen, setSettingsOpen, aiOpen, setAiOpen, aiTab, setAiTab, aiStatus, setAiStatus, aiKey, aiSettings } = useAiAssistant();
  const { provinces, weather, error, agri, profiles, sortedNames } = useLiveData();
  const { sel, dispatch, selected, setSelected, district, provDistricts, dFeat, districtCurrent, pickDistrict, dc, dClim, districtStatus, profile, baseProvince, activeProvince, activeCurrent } = useSelection({ agri, provinces, profiles, weather });
  // Decision modules: comparison set, what-if scenario, operation type, province forecasts, panel tab.
  const { compareKeys, setCompareKeys, queueCompareKeys, scenario, setScenarioNow, scenarioDebounced, operation, setOperation, panelTab, setPanelTab } = useDecisionState(profile);
  const { days, hours, soilNow } = usePlaceForecast(activeProvince);
  const { layer, setLayer, productSel, setProductSel, mapYear, setMapYear, lastWeather, pickProduct, fill, districtFill, tooltipLines, legend } = useMapLayer({ provinces, agri, profiles, weather, profile, baseProvince, districtCurrent, dispatch });

  const dashboardRaw = useMemo(() => deriveDashboard({
    agri, province: activeProvince, district: dClim && dFeat ? dFeat.name : null, historySource: dClim ? "NASA POWER, ilçe merkezi" : "NASA POWER, il merkezi",
    productKey: sel.product, compareKeys, scenario: scenarioDebounced, days, hours, operation, soil: soilNow, weather: activeCurrent, weatherCached: weather?.cached,
  }), [agri, activeProvince, dClim, dFeat, sel.product, compareKeys, scenarioDebounced, days, hours, operation, soilNow, activeCurrent, weather]);
  const dashboard = useDeferredValue(dashboardRaw); // keeps slider dragging smooth

  // Presentation (dark) mode and the jury demo guide.
  const { dark, setDark } = useTheme();
  const { demo, setDemo, demoStep } = useDemo({ provinces, sel, dispatch, provDistricts, setSelected, pickDistrict, setLayer, setMapYear, setScenarioNow, setPanelTab, setCompareKeys, queueCompareKeys, setAiOpen, setAiTab });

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
        <div className="brand"><img className="logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="" /><div><h1>AGRONOVA</h1><p>Yapay zekâ ile tarım planlama · Türkiye</p></div></div>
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
            <>{FEATURES.kpiStrip && dashboard.kpis && sel.province && <KpiStrip kpis={dashboard.kpis} province={sel.province} scenario={scenarioDebounced} highlight={demo === 6} />}
            <MapView provinces={provinces} current={weather?.data ?? null} fill={fill} legend={legend} tooltipLines={tooltipLines} selected={selected} onSelect={setSelected}
              districts={provDistricts} districtFill={districtFill} districtCurrent={districtCurrent} selectedDistrict={district} onDistrict={pickDistrict} />
            {layer === "water" && selected == null && <FutureSwitch provinces={provinces} year={mapYear} onYear={setMapYear} />}</>
          ) : <div className="loading">Harita yükleniyor…</div>}
          {profile && <Top4Strip profile={profile} selected={sel.product} onSelect={(k) => dispatch({ type: "product", product: k })} />}
        </div>
        {provinces && selected != null && !provinces[selected].climate ? (
          <aside className="panel">
            <div className="panel-head"><h2>{provinces[selected].name}</h2><button className="icon-btn" onClick={() => setSelected(null)} aria-label="Paneli kapat">✕</button></div>
            <p className="card">İklim verisi hazırlanıyor.</p>
          </aside>
        ) : provinces && selected != null ? (
          <Panel settings={aiSettings} layerInfo={layerInfo} onClose={() => setSelected(null)}
            place={{
              province: { ...activeProvince!, climate: activeProvince!.climate! }, current: activeCurrent,
              district: dFeat ? { name: dFeat.name, status: districtStatus!, error: dc && "error" in dc ? dc.error : null, coastal: !!dClim?.et0FromProvince } : null, onClearDistrict: () => pickDistrict(null),
              districts: provDistricts?.map((d) => d.properties) ?? null, onDistrict: pickDistrict,
            }}
            crop={{ agri, profile, product: sel.product, onSelectProduct: (k) => dispatch({ type: "product", product: k }), onPlan: openPlan }}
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
        <Assistant open={aiOpen} onClose={() => setAiOpen(false)} tab={aiTab} onTab={setAiTab}
          ai={{ apiKey: aiKey, context: (texts) => ({ ...(provinces && agri ? withMentions(aiContext, texts, { provinces, profiles, weather: weather?.data ?? null, weatherCached: weather?.cached }, agri.catalog) : aiContext), ...(FEATURES.aiAdvisor ? dashboard.advisor : {}) }), onOpenSettings: () => setSettingsOpen(true) }}
          crop={{ agri, profile, product: sel.product }}
          place={{
            provinceNames: sortedNames, onProvince: (n) => setSelected(provinces!.findIndex((p) => p.name === n)),
            districts: provDistricts?.map((d) => ({ id: d.properties.id, name: d.properties.name })) ?? null,
            district: dFeat ? { id: dFeat.id, name: dFeat.name, status: districtStatus! } : null, onDistrict: pickDistrict, history: activeProvince?.history ?? null,
          }} />
      </main>
      {demo != null && <DemoBar step={demo} onStep={(i) => i >= 0 && demoStep(i)} onClose={() => { setDemo(null); setScenarioNow(BASE_SCENARIO); }} />}
      <SettingsDialog open={settingsOpen} value={settings} aiStatus={aiStatus} onAiStatus={setAiStatus} onClose={(s) => { setSettings(s); setSettingsOpen(false); }} />
    </div>
  );
}
