// Shows what the last Groq call was: model, latency, tokens sent. Makes the AI step visible to the user.
import type { CallInfo } from "../ai/bridge";
import type { NumberCheck } from "../modules/numberCheck";

export function CallBadge({ call, fields }: { call: CallInfo; fields?: number }) {
  const sec = (call.ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  return (
    <span className="call-badge small" title="Groq'a gönderilen uygulama verisi ve yanıt süresi">
      ⚡ {call.model ?? "Groq"} · {call.cached ? "önbellekten" : `${sec} sn`}{call.promptTokens != null ? ` · ${call.promptTokens.toLocaleString("tr-TR")} token veri` : ""}{fields ? ` · ${fields} veri bloğu` : ""}
    </span>
  );
}

/** Result of checking the answer's numbers against the data sent to the model. */
export function CheckBadge({ check }: { check: NumberCheck }) {
  if (!check.checked) return null;
  const ok = check.unmatched.length === 0;
  return (
    <span className={`check-badge small ${ok ? "ok" : "warn"}`} title="Cevaptaki sayılar Groq'a gönderilen uygulama verisiyle karşılaştırıldı">
      {ok ? `✓ ${check.matched}/${check.checked} sayı veriyle eşleşti` : `⚠ ${check.checked - check.matched} sayı uygulama verisinde yok: ${check.unmatched.join(", ")} (genel bilgi olabilir, dikkatle okuyun)`}
    </span>
  );
}
