// Checks the numbers in an AI answer against the data that was sent with the question (the chat's guard).
// A number counts as grounded when it equals a context value, its rounding, or the difference of two context values.
// Years, small counting numbers and dates are skipped. Pure function.

export interface NumberCheck { checked: number; matched: number; unmatched: string[] }

const MONTHS = "ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık";
const DATE_AFTER = new RegExp(`^\\s*(${MONTHS})`, "i");
const DATE_BEFORE = new RegExp(`(${MONTHS})\\s*$`, "i");
const TOKEN = /[-−]?\d[\d.,]*\d|[-−]?\d/g;

/** Every number in a JSON-like value (strings too: sentences in the context carry numbers). */
function contextNumbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number" && Number.isFinite(value)) out.push(value);
  else if (typeof value === "string") for (const m of value.matchAll(TOKEN)) out.push(...readings(m[0]));
  else if (Array.isArray(value)) value.forEach((v) => contextNumbers(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => contextNumbers(v, out));
  return out;
}

/** "4.009" may be 4009 (Turkish thousands) or 4.009; "1,1" is 1.1. Return every sensible reading. */
function readings(tok: string): number[] {
  const t = tok.replace("−", "-");
  const out = new Set<number>();
  const tr = Number(t.replace(/\./g, "").replace(",", ".")); // Turkish: . thousands, , decimal
  const en = Number(t.replace(/,/g, "")); // English: , thousands, . decimal
  if (Number.isFinite(tr)) out.add(tr);
  if (Number.isFinite(en)) out.add(en);
  return [...out];
}

const close = (a: number, b: number) => Math.abs(a - b) <= (Math.abs(b) >= 10 ? 0.5 : 0.051) || Math.abs(a - b) <= Math.abs(b) * 0.005;

export function checkNumbers(answer: string, context: unknown): NumberCheck {
  const base = contextNumbers(context).map(Math.abs);
  const values = [...new Set(base.map((v) => Math.round(v * 100) / 100))];
  const inData = (x: number) => values.some((v) => close(x, v));

  // First pass: the answer's numbers, and which are context values.
  const found: { label: string; xs: number[]; ok: boolean }[] = [];
  for (const m of answer.matchAll(TOKEN)) {
    const tok = m[0], at = m.index ?? 0;
    const after = answer.slice(at + tok.length, at + tok.length + 12), before = answer.slice(Math.max(0, at - 10), at);
    const xs = readings(tok).map(Math.abs);
    if (xs.every((x) => Number.isInteger(x) && x <= 10)) continue; // counting words ("3 madde", "2 gün")
    if (xs.some((x) => Number.isInteger(x) && x >= 1990 && x <= 2100)) continue; // years
    if (DATE_AFTER.test(after) || DATE_BEFORE.test(before)) continue; // "13 Aralık"
    const label = (before.endsWith("%") ? "%" : "") + tok + (after.match(/^\s*(°C|mm|m³\/da|kg\/da|gün)/)?.[0] ?? "");
    found.push({ label, xs, ok: xs.some(inData) });
  }
  // Second pass: a difference or percentage worked out from two grounded numbers of the same answer also counts
  // ("616 m³/da, 650'den 34 az"). Only the answer's own numbers are combined, so the check stays strict.
  const sure = found.filter((f) => f.ok).flatMap((f) => f.xs);
  const derived = (x: number) => sure.some((a) => sure.some((b) => a !== b && (close(x, Math.abs(a - b)) || (b > 0 && close(x, (a / b) * 100)) || (b > 0 && close(x, Math.abs(a / b - 1) * 100)))));
  let matched = 0;
  const unmatched: string[] = [];
  for (const f of found) {
    if (f.ok || f.xs.some(derived)) matched++;
    else unmatched.push(f.label);
  }
  const checked = found.length;
  return { checked, matched, unmatched: [...new Set(unmatched)].slice(0, 5) };
}
