// Türkiye-wide "Su, Risk & 2050" view, shown in the intro panel when that tab is chosen with no province selected.
import { useMemo } from "react";
import { DROUGHT_LABEL, nationalOverview, type DroughtRiskLevel } from "../modules/waterDroughtService";
import type { Province } from "../services/live";

export default function TurkeyOverview({ provinces, onSelect }: { provinces: Province[]; onSelect: (name: string) => void }) {
  const o = useMemo(() => nationalOverview(provinces), [provinces]);
  type Row = (typeof o.driest)[number];
  const list = (rows: Row[], value: (r: Row) => string) => (
    <ol className="rank">{rows.map((r) => <li key={r.name}><button className="link" onClick={() => onSelect(r.name)}>{r.name}</button> <b>{value(r)}</b></li>)}</ol>
  );
  return (
    <section className="card" id="turkiye-su">
      <h3>💧 Su, Risk & 2050 <span className="muted small">· Türkiye geneli, {o.provinces} il</span></h3>
      <div className="drought-counts">
        {(["KRITIK", "YUKSEK", "ORTA", "DUSUK"] as DroughtRiskLevel[]).map((l) => (
          <span key={l} className={`risk-pill ${l}`}>{DROUGHT_LABEL[l]} kuraklık: {o.counts[l]} il</span>
        ))}
      </div>
      <h4 className="small">En kurak 5 il (kuraklık indeksi = yağış / buharlaşma)</h4>
      {list(o.driest, (r) => r.aridity.toFixed(2))}
      <h4 className="small">2050'de yağışı en çok azalan</h4>
      {list(o.precipDrop, (r) => `%${r.precipChangePct}`)}
      <h4 className="small">2050'de sıcak günü (35 °C+) en çok artan</h4>
      {list(o.hotRise, (r) => `+${r.hotDaysChange} gün`)}
      <p className="small muted">Kaynak: NASA POWER (2016–2025) ve Dünya Bankası CCKP 2050 projeksiyonu. Bir ile tıklayınca il paneli bu sekmede açılır.</p>
    </section>
  );
}
