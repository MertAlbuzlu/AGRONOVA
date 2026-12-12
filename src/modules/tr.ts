// Turkish case suffixes for crop and province names in generated sentences (vowel harmony, buffer letters).
const base = (name: string) => name.replace(/\s*\(.*\)\s*$/, "").trim();
const lastVowel = (w: string) => [...w.toLocaleLowerCase("tr")].reverse().find((ch) => "aıoueiöü".includes(ch)) ?? "e";
const back = (w: string) => "aıou".includes(lastVowel(w));
const endsVowel = (w: string) => "aıoueiöü".includes(w.toLocaleLowerCase("tr").slice(-1));
const hard = (w: string) => "fstkçşhp".includes(w.toLocaleLowerCase("tr").slice(-1));
// Compound names ending in a possessive (Şeker pancarı, Antep fıstığı) take the "n" buffer.
const compound = (w: string) => /\s\S+[ıiuü]$/.test(w);

/** "Buğday" → "Buğday'a", "Arpa" → "Arpa'ya", "Şeker pancarı" → "Şeker pancarı'na" */
export function dative(name: string) {
  const w = base(name);
  const v = back(w) ? "a" : "e";
  return `${w}'${compound(w) ? "n" : endsVowel(w) ? "y" : ""}${v}`;
}
/** "Arpa" → "Arpa'dan", "Fındık" → "Fındık'tan", "Şeker pancarı" → "Şeker pancarı'ndan" */
export function ablative(name: string) {
  const w = base(name);
  const v = back(w) ? "a" : "e";
  return `${w}'${compound(w) ? "nd" : hard(w) ? "t" : "d"}${v}n`;
}
