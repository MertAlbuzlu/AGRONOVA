import { useMemo, useState } from "react";
import type { ClimateSummary } from "../engine/engine";
import { MONTHS, recommend, regimeOf, specialties, topByTon, type AgriData } from "../engine/planting";
import { periodLabel, seasonality } from "../domain/calendar";
import { CalendarTimeline } from "./ProductViews";

const fmt = (n: number) => Math.round(n).toLocaleString("tr-TR");
const TAG_CLASS: Record<string, string> = { "ilde yaygın": "t-local", "ithalatı azaltır": "t-import", "yeni fırsat": "t-new", "2050'de riskli": "t-risk" };

interface Props { agri: AgriData; province: string; climate: { now: ClimateSummary; y2050: ClimateSummary }; onPick: (engineId: string) => void; selected: string }

export default function LocalAgri({ agri, province, climate, onPick, selected }: Props) {
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const top = useMemo(() => topByTon(agri, province), [agri, province]);
  const special = useMemo(() => specialties(agri, province), [agri, province]);
  const recs = useMemo(() => recommend(agri, province, climate.now, climate.y2050, month), [agri, province, climate, month]);
  const regime = regimeOf(climate.now);
  const nowRecs = recs.filter((r) => r.when === "şimdi");
  const soonRecs = recs.filter((r) => r.when === "yakında");

  const card = (r: (typeof recs)[number]) => (
    <li key={r.crop.key} className={`rec ${r.crop.engineId && r.crop.engineId === selected ? "active" : ""}`}>
      <div className="rec-head">
        <span className="rec-name">{r.crop.icon} {r.crop.name}</span>
        <span className="small muted">{r.crop.method}{r.when === "yakında" ? ` · ${MONTHS[r.month - 1]}` : ""}</span>
      </div>
      <div className="tags">{r.tags.map((t) => <span key={t} className={`tag ${TAG_CLASS[t]}`}>{t}</span>)}</div>
      {(() => { const s = seasonality(r.crop, regime); return <>
        <CalendarTimeline s={s} compact />
        <div className="small">🌱 {s.type}: {periodLabel(s.plantingPeriod)} · 🧺 Hasat: {periodLabel(s.harvestPeriod)}</div>
      </>; })()}
      <details><summary>Neden?</summary><ul className="small">{r.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul></details>
      {r.crop.engineId && <button className="link small" onClick={() => onPick(r.crop.engineId!)}>Sulama/gübre planı →</button>}
    </li>
  );

  return (
    <>
      <section className="card">
        <h3>🌾 Bu ilde ne üretiliyor? <span className="muted small">TÜİK</span></h3>
        <div className="two-col">
          <div>
            <div className="small muted">En çok üretilen</div>
            <ol className="plain">{top.map((c) => <li key={c.code}><span>{c.name}</span><b>{fmt(c.ton)} t</b></li>)}</ol>
          </div>
          <div>
            <div className="small muted">Türkiye'de öne çıktığı</div>
            <ol className="plain">{special.map((c) => <li key={c.code}><span>{c.name}</span><b title={`Türkiye sıralaması: ${c.rank}.`}>%{c.share.toFixed(1)} ({c.rank}.)</b></li>)}</ol>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="row between">
          <h3>📅 Ne ekilir, ne dikilir?</h3>
          <label className="inline small">Ay
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          </label>
        </div>
        <p className="small muted">Yeşil: ekim/dikim ayları · Turuncu: hasat ayları. Kış tipi: {regime}.</p>
        {nowRecs.length ? <ul className="recs">{nowRecs.slice(0, 6).map(card)}</ul> : <p className="small">{MONTHS[month - 1]} ayında açık arazide ekim/dikim önerilmiyor.</p>}
        {soonRecs.length > 0 && (
          <>
            <div className="small muted sub">Önümüzdeki aylar</div>
            <ul className="recs">{soonRecs.slice(0, 4).map(card)}</ul>
          </>
        )}
        <p className="small muted">Genel takvimdir; İl Tarım Müdürlüğü ile teyit edin.</p>
      </section>
    </>
  );
}

// National import gap, for the intro panel.
export function ImportGap({ agri }: { agri: AgriData }) {
  const rows = Object.entries(agri.balance)
    .map(([code, b]) => {
      const s = Object.values(b.self), i = Object.values(b.imp);
      return { code, name: b.name, self: s.reduce((a, x) => a + x, 0) / (s.length || 1), imp: i.reduce((a, x) => a + x, 0) / (i.length || 1) };
    })
    .filter((r) => r.self < 100 && r.imp > 30000 && !/Toplam|Diğer|Şarap|Şeker$/.test(r.name))
    .sort((a, b) => b.imp - a.imp)
    .slice(0, 8);
  return (
    <>
      <h3>Türkiye'nin dışarıdan aldığı ürünler</h3>
      <p className="small muted">Çubuk: Türkiye ihtiyacının yüzde kaçını üretiyor. Sağda yıllık ithalat. (TÜİK)</p>
      <ul className="gap">
        {rows.map((r) => (
          <li key={r.code}>
            <span>{r.name}</span>
            <span className="bar"><span style={{ width: `${Math.min(100, r.self)}%` }} /></span>
            <b>%{r.self.toFixed(0)}</b>
            <span className="small muted">{fmt(r.imp / 1000)} bin t</span>
          </li>
        ))}
      </ul>
    </>
  );
}
