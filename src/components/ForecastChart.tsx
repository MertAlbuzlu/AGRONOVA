import type { IrrigationPlan } from "../engine/engine";

// 16-day water balance: rain + planned irrigation (bars), crop water use ETc and root-zone deficit (lines) vs RAW threshold.
export default function ForecastChart({ plan }: { plan: IrrigationPlan }) {
  const W = 560, H = 210, pad = { l: 34, r: 34, t: 14, b: 34 };
  const n = plan.days.length;
  const bw = (W - pad.l - pad.r) / n;
  const maxBar = Math.max(10, ...plan.days.map((d) => Math.max(d.precip, d.irrigation)));
  const maxDep = Math.max(plan.taw, 1);
  const yBar = (v: number) => H - pad.b - (v / maxBar) * (H - pad.t - pad.b);
  const yDep = (v: number) => H - pad.b - (v / maxDep) * (H - pad.t - pad.b);
  const x = (i: number) => pad.l + i * bw + bw / 2;
  const line = (f: (i: number) => number) => plan.days.map((_, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${f(i).toFixed(1)}`).join(" ");
  const maxEtc = Math.max(1, ...plan.days.map((d) => d.etc));
  const yEtc = (v: number) => H - pad.b - (v / maxEtc) * (H - pad.t - pad.b) * 0.5;

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="16 günlük su dengesi grafiği">
        <line x1={pad.l} x2={W - pad.r} y1={yDep(plan.raw)} y2={yDep(plan.raw)} className="c-raw" />
        <text x={W - pad.r + 2} y={yDep(plan.raw) + 3} className="c-lbl">RAW</text>
        {plan.days.map((d, i) => (
          <g key={d.date}>
            {d.precip > 0 && <rect x={x(i) - bw * 0.38} width={bw * 0.36} y={yBar(d.precip)} height={H - pad.b - yBar(d.precip)} className="c-rain"><title>{`${d.date} yağış ${d.precip} mm`}</title></rect>}
            {d.irrigation > 0 && <rect x={x(i) + bw * 0.02} width={bw * 0.36} y={yBar(d.irrigation)} height={H - pad.b - yBar(d.irrigation)} className="c-irr"><title>{`${d.date} sulama ${d.irrigation} mm (net)`}</title></rect>}
            {i % 2 === 0 && <text x={x(i)} y={H - pad.b + 14} className="c-lbl" textAnchor="middle">{d.date.slice(8)}.{d.date.slice(5, 7)}</text>}
          </g>
        ))}
        <path d={line((i) => yDep(plan.days[i].depletion))} className="c-dep" />
        <path d={line((i) => yEtc(plan.days[i].etc))} className="c-etc" />
        <text x={pad.l - 4} y={pad.t + 6} className="c-lbl" textAnchor="end">{Math.round(maxBar)}</text>
        <text x={pad.l - 4} y={H - pad.b} className="c-lbl" textAnchor="end">0</text>
      </svg>
      <figcaption className="chart-legend">
        <span><i className="sw rain" />Yağış</span><span><i className="sw irr" />Planlanan sulama</span>
        <span><i className="sw dep" />Kök bölgesi nem açığı</span><span><i className="sw etc" />Bitki su tüketimi (ETc)</span>
      </figcaption>
    </figure>
  );
}
