import { useEffect, useRef, useState } from "react";
import { desktopAI, type AiStatus } from "../ai/bridge";

export interface Settings { apiKey: string; autonomy: 1 | 2 | 3 }

// Browser mode only: the key lives in sessionStorage (gone when the tab closes). The desktop app keeps it
// encrypted in its main process instead and the page never holds it.
export const loadSettings = (): Settings => ({
  apiKey: desktopAI() ? "" : sessionStorage.getItem("ab-key") ?? "",
  autonomy: (Number(sessionStorage.getItem("ab-autonomy")) || 2) as Settings["autonomy"],
});

interface Props { open: boolean; value: Settings; onClose: (s: Settings) => void; aiStatus: AiStatus | null; onAiStatus: (s: AiStatus) => void }

export default function SettingsDialog({ open, value, onClose, aiStatus, onAiStatus }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [s, setS] = useState(value);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const desktop = desktopAI();
  useEffect(() => { if (open) { setS(value); setKey(""); ref.current?.showModal(); } else ref.current?.close(); }, [open]);

  const save = async () => {
    // A key typed into the box is saved by either button; stay open and show the error if it fails.
    if (desktop && key.trim()) {
      setBusy(true);
      const st = await desktop.setKey(key);
      onAiStatus(st);
      setBusy(false);
      if (!st.connected) return;
      setKey("");
    }
    if (!desktop) sessionStorage.setItem("ab-key", s.apiKey.trim());
    sessionStorage.setItem("ab-autonomy", String(s.autonomy));
    onClose({ ...s, apiKey: desktop ? "" : s.apiKey.trim() });
  };
  const run = async (f: () => Promise<AiStatus>) => { setBusy(true); onAiStatus(await f()); setBusy(false); setKey(""); };

  return (
    <dialog ref={ref} className="dialog" onCancel={() => onClose(value)} aria-labelledby="set-title">
      <h2 id="set-title">Ayarlar</h2>

      <fieldset>
        <legend>🤖 Yapay zekâ bağlantısı (Groq)</legend>
        {desktop ? (
          <>
            <p className={`small conn ${aiStatus?.connected ? "ok" : "off"}`}>
              {aiStatus == null ? "Kontrol ediliyor…" : aiStatus.connected ? `✓ Bağlı · ${aiStatus.model} · ${aiStatus.source}` : `✕ Bağlı değil${aiStatus.error ? ` · ${aiStatus.error}` : ""}`}
            </p>
            <label className="small">Groq API anahtarı (bir kez girilir, bu bilgisayarda şifreli saklanır)
              <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="gsk_…" autoComplete="off" />
            </label>
            {aiStatus?.connected && aiStatus.models && aiStatus.models.length > 1 && (
              <label className="small">Model
                <select value={aiStatus.model ?? ""} disabled={busy} onChange={(e) => run(() => desktop.setModel(e.target.value))}>
                  {aiStatus.models.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
            )}
            <div className="row">
              <button className="primary" disabled={busy || !key.trim()} onClick={() => run(() => desktop.setKey(key))}>{busy ? "Bağlanıyor…" : "Kaydet ve bağlan"}</button>
              <button disabled={busy} onClick={() => run(() => desktop.test())}>Bağlantıyı test et</button>
              {aiStatus?.source === "kayıtlı anahtar" && <button className="ghost" disabled={busy} onClick={() => run(() => desktop.clearKey())}>Anahtarı sil</button>}
            </div>
            <p className="small muted">Anahtarı console.groq.com/keys adresinden alın. Alternatif: <code>GROQ_API_KEY</code> ortam değişkeni veya uygulama veri klasöründeki <code>.env</code> dosyası; model <code>GROQ_MODEL</code> ile de seçilebilir. Ücretsiz planın dakikalık ve günlük limitleri vardır; limit dolarsa uygulamanın diğer bölümleri çalışmaya devam eder.</p>
          </>
        ) : (
          <>
            <label className="small">Groq API anahtarı (tarayıcı modu: yalnızca bu sekmede tutulur)
              <input type="password" value={s.apiKey} onChange={(e) => setS({ ...s, apiKey: e.target.value })} placeholder="gsk_…" autoComplete="off" />
            </label>
          </>
        )}
        <p className="small muted">Bağlantı yoksa yetiştirme planı ve kararlar uygulamanın kendi verisinden kurallarla hazırlanır.</p>
      </fieldset>

      <fieldset>
        <legend>Otonomi seviyesi</legend>
        {([[1, "Öneri", "Sistem yalnızca önerir"], [2, "Onaylı otonom", "Her karar çiftçi onaylayınca plana eklenir"], [3, "Tam otonom", "Güveni %60 ve üzeri kararlar otomatik plana eklenir (ekipmana komut gönderilmez)"]] as const).map(([v, t, d]) => (
          <label key={v} className="radio"><input type="radio" name="aut" checked={s.autonomy === v} onChange={() => setS({ ...s, autonomy: v })} /> <b>{t}</b> <span className="small muted">{d}</span></label>
        ))}
      </fieldset>
      <div className="row end"><button className="ghost" onClick={() => onClose(value)}>Vazgeç</button><button className="primary" onClick={save} disabled={busy}>{busy ? "Bağlanıyor…" : "Kaydet"}</button></div>
    </dialog>
  );
}
