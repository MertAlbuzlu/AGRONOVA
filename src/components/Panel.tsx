import { useEffect, useMemo, useState } from "react";
import { CROPS, cropById } from "../data/crops";
import { forecastYield, planFertilizer, planIrrigation, rankCrops, stageOn, suitability, type IrrigationPlan, type Method } from "../engine/engine";
import { askAgent, buildContext, decideWithClaude, decideWithRules, guard, type Context, type Decision, type Guarded } from "../ai/agent";
import { forecast, soil, weatherText, type Current, type Province } from "../services/live";
import ForecastChart from "./ForecastChart";
import LocalAgri from "./LocalAgri";
import { ProductSidebar } from "./ProductViews";
import type { ProvinceProfile } from "../domain/profile";
import { localShare, recommend, topByTon, type AgriData } from "../engine/planting";
import type { Settings } from "./SettingsDialog";

const STEPS = ["Algıla", "Hesapla", "Karar ver", "Denetle", "Uygula"] as const;
const STEP_INFO = [
  "Canlı hava, 16 günlük tahmin, toprak nemi ve toprak yapısı çekiliyor",
  "FAO-56 su dengesi, FAO-33 verim ve azot dengesi hesaplanıyor",
  "Yapay zekâ ajanı verileri birlikte yorumlayıp karar veriyor",
  "Güvenlik kuralları: fiziksel ve yasal sınırlar kontrol ediliyor",
  "Otonomi seviyesine göre kararlar uygulanıyor",
];
type Status = "bekliyor" | "uygulandı" | "reddedildi";
interface LogEntry { time: string; text: string }

const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" }) : "—");
const TYPE_ICON: Record<Decision["tur"], string> = { sulama: "💧", gübre: "🧪", koruma: "🛡️", ürün: "🌱", izleme: "👁️" };

export default function Panel({ province, current, settings, agri, profile, product, onSelectProduct, onPlan, layerInfo, onClose }: { onPlan: (cropKey?: string) => void; layerInfo: React.ReactNode; province: Province & { climate: NonNullable<Province["climate"]> }; current: Current | null; settings: Settings; agri: AgriData | null; profile: ProvinceProfile | null; product: string | null; onSelectProduct: (k: string) => void; onClose: () => void }) {
  const rankedNow = useMemo(() => rankCrops(province.climate.now), [province]);
  const rankedFut = useMemo(() => rankCrops(province.climate.y2050), [province]);
  const [cropId, setCropId] = useState(rankedNow[0].crop.id);
  const [method, setMethod] = useState<Method>("damla");
  const [step, setStep] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ctx: Context; plan: IrrigationPlan; out: Guarded; fetchedAt: string; cached: boolean } | null>(null);
  const [status, setStatus] = useState<Status[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [chat, setChat] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [q, setQ] = useState("");
  const [asking, setAsking] = useState(false);

  useEffect(() => { setCropId(rankedNow[0].crop.id); setResult(null); setStep(-1); setChat([]); setLog([]); }, [province.id]);

  const addLog = (text: string) => setLog((l) => [{ time: new Date().toLocaleTimeString("tr-TR"), text }, ...l]);

  async function run() {
    setError(null); setResult(null); setChat([]);
    const crop = cropById(cropId);
    try {
      setStep(0);
      const [fc, sl] = await Promise.all([forecast(province), soil(province)]);
      setStep(1);
      const st = stageOn(crop, new Date());
      const now = suitability(crop, province.climate.now), fut = suitability(crop, province.climate.y2050);
      // Real production beats the simplified climate model: if TÜİK shows the crop is grown here,
      // lift today's suitability and keep only the model's 2050 change on top of it.
      const local = agri ? localShare(agri, province.name, crop.id) : 0;
      const evidence = local >= 1 ? 85 : local > 0 ? 70 : 0;
      if (evidence > now.score) {
        const delta = fut.score - now.score;
        now.score = evidence;
        now.limits = now.limits.filter((l) => l.includes("sulama"));
        fut.score = Math.max(0, Math.min(100, evidence + delta));
      }
      const plan = planIrrigation(crop, sl, fc.data.days, fc.data.soilMoisture, method);
      const y = forecastYield(crop, now.score, plan);
      const f = planFertilizer(crop, sl, y.withPlan, fc.data.days, st);
      const month = new Date().getMonth() + 1;
      const extra = agri ? {
        ilUretimi: topByTon(agri, province.name, 8).map((c) => ({ urun: c.name, ton: Math.round(c.ton), turkiyePayi: +c.share.toFixed(1) })),
        ekimOnerileri: recommend(agri, province.name, province.climate.now, province.climate.y2050, month).slice(0, 8).map((r) => ({ urun: r.crop.name, zaman: r.when, etiketler: r.tags, yeterlilik: r.selfPercent == null ? null : Math.round(r.selfPercent) })),
      } : {};
      const ctx = buildContext(province, crop, now, fut, { now: rankedNow, fut: rankedFut }, st, current, sl, plan, y, f, method, extra);
      setStep(2);
      let out, mode: "ai" | "kural" = "kural";
      if (settings.apiKey) {
        try { out = await decideWithClaude(settings.apiKey, ctx); mode = "ai"; }
        catch (e) { setError(`Yapay zekâ çağrısı başarısız, kural tabanlı motora geçildi: ${(e as Error).message}`); out = decideWithRules(ctx); }
      } else out = decideWithRules(ctx);
      setStep(3);
      const g = guard(out, ctx, mode);
      setStep(4);
      // Level 3: auto-apply confident decisions; level 2: wait for approval; level 1: advisory only.
      const s: Status[] = g.kararlar.map((d) => (settings.autonomy === 3 && d.guven >= 0.6 ? "uygulandı" : "bekliyor"));
      setStatus(s);
      setResult({ ctx, plan, out: g, fetchedAt: fc.fetchedAt, cached: fc.cached });
      g.kararlar.forEach((d, i) => s[i] === "uygulandı" && addLog(`Otomatik uygulandı: ${d.baslik} (güven %${Math.round(d.guven * 100)})`));
      g.duzeltmeler.forEach((x) => addLog(`Güvenlik düzeltmesi: ${x}`));
      setStep(5);
    } catch (e) {
      setError(`Veri alınamadı: ${(e as Error).message}`); setStep(-1);
    }
  }

  function decide(i: number, s: Status) {
    setStatus((arr) => arr.map((x, k) => (k === i ? s : x)));
    addLog(`${s === "uygulandı" ? "Onaylandı" : "Reddedildi"}: ${result!.out.kararlar[i].baslik}`);
  }

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim() || !result || !settings.apiKey) return;
    const h = [...chat, { role: "user" as const, content: q.trim() }];
    setChat(h); setQ(""); setAsking(true);
    try { setChat([...h, { role: "assistant", content: await askAgent(settings.apiKey, result.ctx, result.out, h) }]); }
    catch (err) { setChat([...h, { role: "assistant", content: `Hata: ${(err as Error).message}` }]); }
    setAsking(false);
  }

  const crop = cropById(cropId);
  const st = stageOn(crop, new Date());
  const running = step >= 0 && step < 5;

  return (
    <aside className="panel" aria-label={`${province.name} paneli`}>
      <header className="panel-head">
        <div>
          <h2>{province.name}</h2>
          {current && <p className="muted">{current.temp.toFixed(1)}°C · {weatherText(current.code)} · Nem %{current.humidity} · Rüzgâr {current.wind} km/s</p>}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Paneli kapat">✕</button>
      </header>

      {layerInfo}

      {profile && <ProductSidebar profile={profile} selected={product} onSelect={onSelectProduct} agri={agri} onAiPlan={onPlan}
        onPlan={(id) => { setCropId(id); document.getElementById("agri-brain")?.scrollIntoView({ behavior: "smooth" }); }} />}

      {agri ? (
        <LocalAgri agri={agri} province={province.name} climate={province.climate} selected={cropId}
          onPick={(id) => { setCropId(id); document.getElementById("agri-brain")?.scrollIntoView({ behavior: "smooth" }); }} />
      ) : <p className="muted small">TÜİK üretim verisi yükleniyor…</p>}

      <section className="card">
        <h3>İklim <span className="muted small">(son 4 yıl → 2050 tahmini)</span></h3>
        <div className="climate-grid">
          {([["Ort. sıcaklık", "meanTemp", "°C"], ["Yıllık yağış", "annualPrecip", "mm"], ["Don günü", "frostDays", "gün"], ["35°C+ gün", "hotDays", "gün"]] as const).map(([l, k, u]) => (
            <div key={k} className="metric"><span className="muted small">{l}</span><b>{province.climate.now[k]} {u}</b><span className="small delta">2050: {province.climate.y2050[k]} {u}</span></div>
          ))}
        </div>
      </section>


      <section className="card brain" id="agri-brain">
        <h3>🧠 Sulama ve gübre planı (16 gün)</h3>
        <div className="row">
          <label>Ürün
            <select value={cropId} onChange={(e) => setCropId(e.target.value)}>
              {CROPS.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
          </label>
          <label>Sulama yöntemi
            <select value={method} onChange={(e) => setMethod(e.target.value as Method)}>
              <option value="damla">Damla (%90)</option><option value="yağmurlama">Yağmurlama (%75)</option><option value="salma">Salma (%50)</option>
            </select>
          </label>
        </div>
        <p className="muted small">Evre: <b>{st.stage}</b>{st.inSeason ? ` (sezonun ${st.day}. günü, Kc ${st.kc.toFixed(2)})` : ""} · Mod: <b>{settings.apiKey ? "Yapay zekâ (Claude)" : "Kural tabanlı"}</b> · Otonomi: <b>Seviye {settings.autonomy}</b></p>
        <button className="primary" onClick={run} disabled={running}>{running ? "Döngü çalışıyor…" : "Otonom döngüyü çalıştır"}</button>

        {step >= 0 && (
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>
                <b>{s}</b><span className="small muted">{i === 2 && !settings.apiKey ? "Kural tabanlı motor karar veriyor (yapay zekâ için ayarlardan API anahtarı girin)" : STEP_INFO[i]}</span>
              </li>
            ))}
          </ol>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {result && (
        <>
          <section className="card">
            <div className="kpis">
              <div className="kpi"><span>Su tasarrufu (16 gün)</span><b>{result.plan.savedM3PerHa.toLocaleString("tr-TR")} m³/ha</b><small>klasik salma sulamaya göre</small></div>
              <div className="kpi"><span>Planlanan sulama</span><b>{result.plan.totalGross} mm</b><small>net {result.plan.totalNet} mm · {method}</small></div>
              <div className="kpi"><span>Verim tahmini</span><b>{result.ctx.verim.withPlan} {result.ctx.verim.unit}</b><small>sulamasız: {result.ctx.verim.rainfed}</small></div>
              <div className="kpi"><span>Azot önerisi</span><b>{result.ctx.gubre.recommendKgHa} kg/ha</b><small>ihtiyaç {result.ctx.gubre.needKgHa} − toprak {result.ctx.gubre.soilSupplyKgHa}</small></div>
            </div>
            <ForecastChart plan={result.plan} />
            <p className="muted small">Veri: Open-Meteo {result.cached ? "(önbellek)" : "(canlı)"} {new Date(result.fetchedAt).toLocaleString("tr-TR")} · Toprak: {result.ctx.toprak.source}, {result.ctx.toprak.texture} (kil %{result.ctx.toprak.clay}, kum %{result.ctx.toprak.sand})</p>
          </section>

          <section className="card">
            <h3>Kararlar <span className={`badge ${result.out.mode}`}>{result.out.mode === "ai" ? "Yapay zekâ" : "Kural tabanlı"}</span></h3>
            <p>{result.out.ozet}</p>
            {result.out.uyarilar.length > 0 && <ul className="warnings">{result.out.uyarilar.map((u, i) => <li key={i}>⚠️ {u}</li>)}</ul>}
            <div className="decisions">
              {result.out.kararlar.map((d, i) => (
                <article key={i} className={`decision ${status[i]}`}>
                  <header>
                    <span className="d-type">{TYPE_ICON[d.tur]} {d.tur}</span>
                    <span className="d-conf" title="Güven">%{Math.round(d.guven * 100)}</span>
                  </header>
                  <h4>{d.baslik}</h4>
                  <p className="d-action">{d.eylem}</p>
                  <p className="small muted">{fmtDate(d.tarih)}{d.miktar != null ? ` · ${d.miktar} ${d.birim ?? ""}` : ""}</p>
                  <details><summary>Gerekçe</summary><p className="small">{d.gerekce}</p><p className="small muted">Kaynak: {d.kaynaklar.join(", ")}</p></details>
                  {status[i] === "bekliyor" && settings.autonomy >= 2 ? (
                    <div className="d-actions"><button onClick={() => decide(i, "uygulandı")}>Onayla</button><button className="ghost" onClick={() => decide(i, "reddedildi")}>Reddet</button></div>
                  ) : (
                    <p className="small d-status">{status[i] === "uygulandı" ? "✓ Uygulandı" : status[i] === "reddedildi" ? "✕ Reddedildi" : "Öneri"}</p>
                  )}
                </article>
              ))}
            </div>
            {result.out.duzeltmeler.length > 0 && (
              <div className="guard"><b>🛡️ Güvenlik denetimi</b><ul>{result.out.duzeltmeler.map((x, i) => <li key={i} className="small">{x}</li>)}</ul></div>
            )}
          </section>

          <section className="card">
            <h3>2050 görünümü</h3>
            <p>{result.out.iklim2050}</p>
            <p className="muted small">Bu ilde {crop.name} uygunluğu: bugün {result.ctx.iklimUygunluk.bugun}/100 → 2050 {result.ctx.iklimUygunluk.y2050}/100</p>
          </section>

          <section className="card">
            <h3>AGRI BRAIN'e sor</h3>
            {settings.apiKey ? (
              <>
                <div className="chat" aria-live="polite">
                  {chat.map((m, i) => <p key={i} className={`msg ${m.role}`}>{m.content}</p>)}
                  {asking && <p className="msg assistant muted">Düşünüyor…</p>}
                </div>
                <form onSubmit={ask} className="row">
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ör. Neden bu hafta gübre yok?" aria-label="Soru" />
                  <button disabled={asking || !q.trim()}>Sor</button>
                </form>
              </>
            ) : <p className="muted small">Soru sormak için ayarlardan Claude API anahtarı girin.</p>}
          </section>

          {log.length > 0 && (
            <section className="card">
              <h3>Karar günlüğü</h3>
              <ul className="log">{log.map((l, i) => <li key={i} className="small"><span className="muted">{l.time}</span> {l.text}</li>)}</ul>
            </section>
          )}
        </>
      )}
    </aside>
  );
}
