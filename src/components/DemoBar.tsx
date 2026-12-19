// Jury demo guide: an 8-step bar at the bottom. Each step drives the app (province, tab, scenario) through callbacks;
// nothing is disabled, the user can keep clicking around while it is open.
import { DEMO_STEPS } from "../demo/demoSteps";

export default function DemoBar({ step, onStep, onClose }: { step: number; onStep: (i: number) => void; onClose: () => void }) {
  const s = DEMO_STEPS[step];
  return (
    <div className="demo-bar" role="region" aria-label="Jüri demo rehberi">
      <ol className="demo-steps">
        {DEMO_STEPS.map((d, i) => (
          <li key={d.title}><button className={i === step ? "on" : i < step ? "done" : ""} onClick={() => onStep(i)} aria-current={i === step ? "step" : undefined}>{i + 1}. {d.title}</button></li>
        ))}
      </ol>
      <p className="demo-text"><b>{step + 1}/{DEMO_STEPS.length} · {s.title}:</b> {s.text}</p>
      <div className="demo-nav">
        <button onClick={() => onStep(step - 1)} disabled={step === 0}>← Geri</button>
        {step < DEMO_STEPS.length - 1 ? <button className="primary" onClick={() => onStep(step + 1)}>İleri →</button> : <button className="primary" onClick={onClose}>Bitir</button>}
        <button className="icon-btn" onClick={onClose} aria-label="Demo modunu kapat">✕</button>
      </div>
    </div>
  );
}
