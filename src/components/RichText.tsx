// Renders the small Markdown subset the AI uses (headings, **bold**, bullet and numbered lists) as React elements.
// No HTML injection: the text only ever becomes element children.
type Part = { text: string; bold: boolean };
export type Block = { kind: "p" | "h"; parts: Part[] } | { kind: "ul" | "ol"; items: Part[][] };

const inline = (s: string): Part[] =>
  s.split(/\*\*(.+?)\*\*/g).map((text, i) => ({ text, bold: i % 2 === 1 })).filter((p) => p.text);

/** Removes what models sometimes add despite instructions: HTML line breaks/tags, horizontal rules, table pipes. */
export function cleanAnswer(src: string): string {
  return src
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .split(/\r?\n/)
    .filter((l) => !/^\s*([-*_]\s*){3,}$/.test(l) && !/^\s*\|?\s*:?-{3,}/.test(l))
    .map((l) => l.replace(/^\s*\|(.*)\|\s*$/, (_, x: string) => x.split("|").map((c) => c.trim()).filter(Boolean).join(" · ")))
    .join("\n");
}

export function parseRich(src: string): Block[] {
  src = cleanAnswer(src);
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) blocks.push({ kind: "p", parts: inline(para.join("\n")) }); para = []; };
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const ul = line.match(/^\s*[*\-•]\s+(.*)$/), ol = line.match(/^\s*\d+[.)]\s+(.*)$/), h = line.match(/^#{1,6}\s+(.*)$/);
    const list = ul ? "ul" : ol ? "ol" : null;
    if (list) {
      flush();
      const last = blocks[blocks.length - 1];
      const item = inline((ul ?? ol)![1]);
      if (last && last.kind === list) last.items.push(item); else blocks.push({ kind: list, items: [item] });
    } else if (h) { flush(); blocks.push({ kind: "h", parts: inline(h[1].replace(/\*\*/g, "")) }); }
    else if (!line.trim()) flush();
    else para.push(line);
  }
  flush();
  return blocks;
}

const Parts = ({ parts }: { parts: Part[] }) => <>{parts.map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}</>;

export default function RichText({ text }: { text: string }) {
  return (
    <div className="rich">
      {parseRich(text).map((b, i) =>
        b.kind === "p" ? <p key={i}><Parts parts={b.parts} /></p>
        : b.kind === "h" ? <p key={i} className="rich-h"><Parts parts={b.parts} /></p>
        : b.kind === "ul" ? <ul key={i}>{b.items.map((it, j) => <li key={j}><Parts parts={it} /></li>)}</ul>
        : b.kind === "ol" ? <ol key={i}>{b.items.map((it, j) => <li key={j}><Parts parts={it} /></li>)}</ol> : null)}
    </div>
  );
}
