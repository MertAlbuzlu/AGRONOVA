// "Son 10 yıl ve bugün": renders historyService results (forecast vs normal, this month's frequencies, yearly bars).
import type { ClimateHistory, HistoryInsight } from "../modules/historyService";
import { DEMO_TARGET } from "../demo/demoSteps";

const f1 = (x: number) => x.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
const signed = (x: number, u: string) => `${x > 0 ? "+" : ""}${f1(x)}${u}`;

export function HistoryCard({ insight: x, history: h, place }: { insight: HistoryInsight | null; history: ClimateHistory | null; place: string }) {
  if (!x || !h) return null;
  const maxP = Math.max(...h.years.map((y) => y.p), 1);
  const meanP = h.years.reduce((s, y) => s + y.p, 0) / h.years.length;
  const meanT = h.years.reduce((s, y) => s + y.t, 0) / h.years.length;
  return (
    <section className="card" id={DEMO_TARGET.history}>
      <h3>📈 Son 10 yıl ve bugün <span className="muted small">· {place}, {x.period}</span></h3>
      <div className="metrics3">
        <div><span className="muted small">16 gün sıcaklık</span><b className={x.forecast && x.forecast.dT >= 1 ? "bad-text" : ""}>{x.forecast ? signed(x.forecast.dT, " °C") : "—"}</b><span className="small muted">aynı dönemin normaline göre</span></div>
        <div><span className="muted small">16 gün yağış</span><b>{x.forecast ? (x.forecast.pRatioPct == null ? `${x.forecast.pForecast} mm` : `%${x.forecast.pRatioPct}`) : "—"}</b><span className="small muted">{x.forecast ? `normal ${x.forecast.pNormal} mm` : "tahmin yok"}</span></div>
        <div><span className="muted small">{x.month.name} don günü</span><b>%{Math.round(x.month.frostPct)}</b><span className="small muted">son 10 yılın oranı</span></div>
      </div>
      <div className="yearbars" role="img" aria-label="Son 10 yılın yıllık yağış ve sıcaklığı">
        {h.years.map((y) => (
          <div key={y.y} className="yb" title={`${y.y}: ${y.p} mm yağış, ort. ${f1(y.t)} °C, ${y.hot} gün 35 °C+, ${y.frost} don günü`}>
            <span className={`yb-t ${y.t > meanT ? "warm" : "cool"}`}>{f1(y.t)}°</span>
            <div className="yb-bar"><div className={y.p < meanP ? "dry" : "wet"} style={{ height: `${(y.p / maxP) * 100}%` }} /></div>
            <span className="yb-y">{String(y.y).slice(2)}</span>
          </div>
        ))}
      </div>
      <p className="small muted">Sütun: yıllık yağış (kahverengi = ortalamanın altı). Üstte: yıllık ortalama sıcaklık (kırmızı = ortalamanın üstü).</p>
      <ul className="small hist-list">{x.sentences.map((s) => <li key={s}>{s}</li>)}</ul>
      <p className="small muted">Kaynak: {x.source} günlük ölçüm/yeniden analiz, {x.period}. Sıklıklar geçmişe dayalıdır; gelecek için garanti değildir.</p>
    </section>
  );
}
