// Shows what the last Groq call was: model, latency, tokens sent. Makes the AI step visible to the user.
import type { CallInfo } from "../ai/bridge";

export function CallBadge({ call, fields }: { call: CallInfo; fields?: number }) {
  const sec = (call.ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  return (
    <span className="call-badge small" title="Groq'a gönderilen uygulama verisi ve yanıt süresi">
      ⚡ {call.model ?? "Groq"} · {call.cached ? "önbellekten" : `${sec} sn`}{call.promptTokens != null ? ` · ${call.promptTokens.toLocaleString("tr-TR")} token veri` : ""}{fields ? ` · ${fields} veri bloğu` : ""}
    </span>
  );
}
