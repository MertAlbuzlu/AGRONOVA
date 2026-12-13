// Jury demo guide: an 8-step bar at the bottom. Each step drives the app (province, tab, scenario) through callbacks;
// nothing is disabled, the user can keep clicking around while it is open.
interface DemoStep { title: string; text: string }

const DEMO_STEPS: DemoStep[] = [
  { title: "Problem", text: "İklim değişikliği, su kıtlığı ve yanlış ürün seçimi: Türkiye'nin büyük bölümünde yıllık buharlaşma yağıştan fazla (haritada kahverengi alanlar, NASA POWER 2016–2025)." },
  { title: "2050", text: "Aynı harita 2050 iklimiyle (CMIP6 SSP2-4.5): kritik kuraklıktaki il sayısı artıyor. Üstteki Bugün / 2050 düğmesiyle karşılaştırın." },
  { title: "Van & canlı veri", text: "Van seçildi: Open-Meteo'dan anlık sıcaklık, nem ve rüzgâr; NASA POWER'dan iklim; TÜİK'ten il üretimi." },
  { title: "AI karşılaştırma & risk", text: "Arpa, Buğday ve Şeker pancarı su ihtiyacı, iklim dayanıklılığı, bölge koşulları ve ekim dönemine göre karşılaştırılıyor; ürüne özel riskler kontrol ediliyor." },
  { title: "İlçe & 10 yıl", text: "Adana › Kozan: il merkezi kritik kurakken ilçe farklı. Son 10 yılın ölçümü bugünle karşılaştırılıyor: 16 günlük tahmin normale göre, bu ayın don günü oranı." },
  { title: "Gelecek senaryosu", text: "+2 °C sıcaklık ve %25 daha az yağış: hangi ürünler risk altına giriyor, hangileri dayanıklı kalıyor?" },
  { title: "Sürdürülebilirlik etkisi", text: "Daha az su isteyen alternatife geçişin tahmini su tasarrufu, iklim dayanıklılığı ve sulama yöntemiyle kazanılan su (m³/dekar) üstteki göstergelerde." },
  { title: "Doğrulanmış AI", text: "Yapay zekâya sorun (ör. \"Bu ay don olasılığı nedir?\"): cevabın altında model, süre, gönderilen veri ve ✓ rozeti var; cevaptaki sayılar uygulama verisiyle otomatik karşılaştırılır." },
];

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
