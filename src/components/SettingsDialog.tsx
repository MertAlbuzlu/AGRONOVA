import { useEffect, useRef, useState } from "react";

export interface Settings { apiKey: string; autonomy: 1 | 2 | 3 }

// API key lives only in sessionStorage: gone when the tab closes, never in the repo.
export const loadSettings = (): Settings => ({
  apiKey: sessionStorage.getItem("ab-key") ?? "",
  autonomy: (Number(sessionStorage.getItem("ab-autonomy")) || 2) as Settings["autonomy"],
});

export default function SettingsDialog({ open, value, onClose }: { open: boolean; value: Settings; onClose: (s: Settings) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [s, setS] = useState(value);
  useEffect(() => { if (open) { setS(value); ref.current?.showModal(); } else ref.current?.close(); }, [open]);

  const save = () => {
    sessionStorage.setItem("ab-key", s.apiKey.trim());
    sessionStorage.setItem("ab-autonomy", String(s.autonomy));
    onClose({ ...s, apiKey: s.apiKey.trim() });
  };

  return (
    <dialog ref={ref} className="dialog" onCancel={() => onClose(value)} aria-labelledby="set-title">
      <h2 id="set-title">Ayarlar</h2>
      <label>Claude API anahtarı
        <input type="password" value={s.apiKey} onChange={(e) => setS({ ...s, apiKey: e.target.value })} placeholder="sk-ant-…" autoComplete="off" />
      </label>
      <p className="small muted">Anahtar yalnızca bu sekmede tutulur ve doğrudan Anthropic API'sine gönderilir. Boş bırakılırsa kural tabanlı karar motoru çalışır.</p>
      <fieldset>
        <legend>Otonomi seviyesi</legend>
        {([[1, "Öneri", "Sistem önerir, hiçbir şey uygulanmaz"], [2, "Onaylı otonom", "Her karar çiftçi onayıyla uygulanır"], [3, "Tam otonom", "Güveni %60 ve üzeri kararlar otomatik uygulanır"]] as const).map(([v, t, d]) => (
          <label key={v} className="radio"><input type="radio" name="aut" checked={s.autonomy === v} onChange={() => setS({ ...s, autonomy: v })} /> <b>{t}</b> <span className="small muted">{d}</span></label>
        ))}
      </fieldset>
      <div className="row end"><button className="ghost" onClick={() => onClose(value)}>Vazgeç</button><button className="primary" onClick={save}>Kaydet</button></div>
    </dialog>
  );
}
