// Turkish case suffixes for crop names in generated sentences (vowel harmony, buffer letters, softening).
// Crop names are common nouns: TDK spelling has no apostrophe and lower case mid-sentence ("buğdaya", "şeker pancarından").
const base = (name: string) => name.replace(/\s*\(.*\)\s*$/, "").trim().toLocaleLowerCase("tr");
const SOFT: Record<string, string> = { k: "ğ", ç: "c", p: "b", t: "d" };
const syllables = (w: string) => [...w.split(" ").pop()!].filter((ch) => "aıoueiöü".includes(ch)).length;
// A vowel-initial suffix softens a final k/ç/p/t of a word with more than one syllable (fındık → fındığa); "nk" → "ng".
const soften = (w: string) => {
  const last = w.slice(-1);
  if (!SOFT[last] || syllables(w) < 2) return w;
  return w.slice(0, -1) + (last === "k" && w.slice(-2, -1) === "n" ? "g" : SOFT[last]);
};
const lastVowel = (w: string) => [...w.toLocaleLowerCase("tr")].reverse().find((ch) => "aıoueiöü".includes(ch)) ?? "e";
const back = (w: string) => "aıou".includes(lastVowel(w));
const endsVowel = (w: string) => "aıoueiöü".includes(w.toLocaleLowerCase("tr").slice(-1));
const hard = (w: string) => "fstkçşhp".includes(w.toLocaleLowerCase("tr").slice(-1));
// Compound names ending in a possessive (Şeker pancarı, Antep fıstığı) take the "n" buffer.
const compound = (w: string) => /\s\S+[ıiuü]$/.test(w);

/** "Buğday" → "buğdaya", "Arpa" → "arpaya", "Fındık" → "fındığa", "Şeker pancarı" → "şeker pancarına" */
export function dative(name: string) {
  const w = base(name);
  const v = back(w) ? "a" : "e";
  if (compound(w)) return `${w}n${v}`;
  return endsVowel(w) ? `${w}y${v}` : `${soften(w)}${v}`;
}
/** "Arpa" → "arpadan", "Fındık" → "fındıktan", "Şeker pancarı" → "şeker pancarından" */
export function ablative(name: string) {
  const w = base(name);
  const v = back(w) ? "a" : "e";
  return `${w}${compound(w) ? "nd" : hard(w) ? "t" : "d"}${v}n`;
}
