// "Sulama Yöntemleri" card of the AI advisor tab: renders irrigationAnalysisService results; computes nothing itself.
import { useState } from "react";
import { askAdvisor, type AdvisorContext, type AdvisorReply } from "../modules/aiAdvisorService";
import { differenceFrom, irrigationContext, IRRIGATION_METHODS, methodLabel, type IrrigationAnalysis, type IrrigationMethod } from "../modules/irrigationAnalysisService";
import RichText from "./RichText";
import { CallBadge, CheckBadge } from "./CallBadge";

const QUESTION = "Bu ürün ve il için sulama yöntemlerini karşılaştır: hangisi en yüksek verimi, hangisi en az suyu sağlıyor ve en sürdürülebilir yöntem hangisi? Sayıları yalnızca irrigationAnalysis verisinden al. Verimin toprak, gübreleme, çeşit, hastalık, iklim ve uygulama kalitesine de bağlı olduğunu kısaca belirt ve güven düzeyini irrigationAnalysis.guvenDuzeyi alanından ver.";
const fmt = (n: number) => n.toLocaleString("tr-TR");
const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;

function Bars({ title, rows, unit }: { title: string; rows: { label: string; value: number | null; tone: string; dim: boolean }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0));
  return (
    <div className="hbars">
      <b className="small">{title}</b>
      {rows.map((r) => (
        <div key={r.label} className={`hbar ${r.dim ? "dim" : ""}`}>
          <span className="hbar-l">{r.label}</span>
          <div className="sbar-track"><div className={`sbar-fill ${r.tone}`} style={{ width: `${((r.value ?? 0) / max) * 100}%` }} /></div>
          <span className="hbar-v">{r.value == null ? "—" : `${fmt(r.value)} ${unit}`}</span>
        </div>
      ))}
    </div>
  );
}

export function IrrigationCard({ analysis: a, apiKey, advisor }: { analysis: IrrigationAnalysis | null; apiKey: string; advisor: AdvisorContext }) {
  const [current, setCurrent] = useState<IrrigationMethod | null>(null);
  const [ai, setAi] = useState<{ key: string; reply: AdvisorReply } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!a) return <section className="card" id="sulama"><h3>💧 Sulama Yöntemleri</h3><p className="muted small">Karşılaştırma için haritadan veya ürün listesinden bir ürün seçin.</p></section>;
  const key = `${a.province}|${a.crop}|${current ?? "-"}`;
  const rec = a.recommended ? a.methods.find((m) => m.method === a.recommended)! : null;
  const recDiff = rec ? differenceFrom(a, current, rec.method) : null;
  const tone = (m: IrrigationMethod) => (m === a.recommended ? "hi" : m === "salma" ? "lo" : "ok");
  const rows = (v: (m: IrrigationAnalysis["methods"][number]) => number | null) => a.methods.map((m) => ({ label: m.label, value: m.suitable ? v(m) : null, tone: tone(m.method), dim: !m.suitable }));
  async function explain() {
    setBusy(true);
    const reply = await askAdvisor(apiKey, { ...advisor, irrigationAnalysis: irrigationContext(a!, current) }, [{ role: "user", content: QUESTION }]);
    setAi({ key, reply }); setBusy(false);
  }
  return (
    <section className="card" id="sulama">
      <h3>💧 Sulama Yöntemleri <span className="muted small">· {a.crop}, {a.province}</span></h3>
      <label className="small">Mevcut yönteminiz{" "}
        <select value={current ?? ""} onChange={(e) => setCurrent((e.target.value || null) as IrrigationMethod | null)}>
          <option value="">Bilinmiyor (salmaya göre karşılaştır)</option>
          {IRRIGATION_METHODS.map((m) => <option key={m} value={m}>{methodLabel(m)}</option>)}
        </select>
      </label>
      <div className="metrics3">
        <div><span className="muted small">Net sulama ihtiyacı</span><b>{fmt(a.netIrrigationMm)} m³/da</b><span className="small muted">ihtiyaç {a.needMm} − etkili yağış {a.effectiveRainMm} mm</span></div>
        <div><span className="muted small">Önerilen yöntem</span><b>{rec ? rec.label : "—"}</b><span className="small muted">en sürdürülebilir</span></div>
        <div><span className="muted small">Su tasarrufu</span><b>{recDiff ? `%${-recDiff.waterPct}` : "—"}</b><span className="small muted">{current ? `mevcut yönteme (${methodLabel(current)}) göre` : "salma sulamaya göre"}</span></div>
      </div>
      {a.netIrrigationMm === 0 ? <p className="small ok-text">{a.recommendationReason}</p> : (
        <>
          <Bars title="Tahmini hasat miktarı (kg/dekar)" unit="kg/da" rows={rows((m) => m.yieldKgDa)} />
          {!a.yieldAvailable && <p className="small bad-text">Bu ürün için verim tahmini yapılamadı: {a.missing[0]}. Kesin kg/dekar değeri verilmez; yalnızca su karşılaştırması gösterilir.</p>}
          <Bars title="Sezonluk su tüketimi (m³/dekar)" unit="m³/da" rows={rows((m) => m.waterM3Da)} />
          <p className="small">
            <b>En yüksek verim:</b> {a.bestYield.length ? a.bestYield.map(methodLabel).join(", ") : a.yieldAvailable ? "uygun yöntemler arasında fark yok" : "hesaplanamadı"} · <b>En az su:</b> {a.leastWater ? methodLabel(a.leastWater) : "—"}
          </p>
          <p className="small">{a.recommendationReason}</p>
        </>
      )}
      <div className="irr-cards">
        {a.methods.map((m) => {
          const d = differenceFrom(a, current, m.method);
          return (
            <details key={m.method} className={`irr ${m.suitable ? "" : "dim"} ${m.method === a.recommended ? "rec" : ""}`}>
              <summary>
                <b>{m.label}</b>{m.method === a.recommended && <span className="risk-pill DUSUK">Önerilen</span>}{!m.suitable && <span className="risk-pill UYGULANMAZ">Uygun değil</span>}
                <span className="small muted irr-sum">randıman %{m.efficiencyPct} · {fmt(m.waterM3Da)} m³/da · tasarruf %{m.savingPct}{m.yieldKgDa != null ? ` · ${fmt(m.yieldKgDa)} kg/da` : ""}</span>
              </summary>
              <p className="small">{m.suitable ? "" : `${m.suitabilityNote}. `}{current !== m.method && <>Mevcut yönteme göre: su {signed(d.waterM3Da)} m³/da{d.yieldPct != null ? `, verim %${signed(d.yieldPct)}` : ""}.</>}</p>
              <p className="small"><b>Avantaj:</b> {m.pros.join("; ")}.</p>
              <p className="small"><b>Dezavantaj:</b> {m.cons.join("; ")}.</p>
              <p className="small muted"><b>Uygun ürün/arazi:</b> {m.fits}.</p>
            </details>
          );
        })}
      </div>
      <div className="irr-ai">
        <button className="primary" onClick={explain} disabled={busy}>{busy ? "Değerlendiriliyor…" : "🤖 AI değerlendirmesi"}</button>
        {ai?.key === key && (
          <div className="irr-ai-text">
            <span className={`src-badge ${ai.reply.source}`}>{ai.reply.source === "ai" ? "Groq yapay zekâ" : "Kural tabanlı"}</span> <span className="small muted">güven: {ai.reply.confidence}</span>{ai.reply.call && <> <CallBadge call={ai.reply.call} fields={ai.reply.contextFields} /></>}{ai.reply.check && <> <CheckBadge check={ai.reply.check} /></>}
            {ai.reply.notice && <p className="small muted">{ai.reply.notice}</p>}
            <RichText text={ai.reply.text} />
          </div>
        )}
      </div>
      <p className="small muted">{a.caveat} Güven düzeyi: <b>{a.confidence}</b>.</p>
      <details>
        <summary className="small">Kullanılan veriler ve varsayımlar</summary>
        <p className="small"><b>Gerçek veriler:</b></p><ul className="small">{a.realData.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="small"><b>Tahmin ve varsayımlar:</b></p><ul className="small">{a.estimates.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="small"><b>Eksik veriler:</b> {a.missing.join(", ")}.</p>
      </details>
    </section>
  );
}
