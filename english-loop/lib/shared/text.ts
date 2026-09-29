/**
 * Shared word tokenizer — the same word rule as the dictionary (`isWordShape`)
 * and vocab keys: lowercased `[\p{L}'-]+` tokens. Used by READ coverage stats
 * (client) and corpus tooling (server) so tokens always match store keys.
 */
export const tokenize = (text: string): string[] => text.toLowerCase().match(/[\p{L}'-]+/gu) ?? [];

/** One text-layer span, shaped like the READ viewer builds from pdf.js items. */
interface SpanLike {
  str: string;
  x: number;
  y: number;
  fs: number;
  w: number;
}

/** One mapped character: text index → (span index, char offset in that span). */
interface CharRef {
  si: number;
  off: number;
}

const isWs = (ch: string): boolean => /\s/.test(ch); // includes U+00A0, U+2009, U+202F, …

/**
 * Map a manifest sentence onto the viewer's spans by matching the NON-WHITESPACE
 * character streams (bounded forward resync on mismatch).
 *
 * Why not char-exact walking: the manifest collapses every whitespace run to a
 * single space (extract_book_text.mjs), while pdf.js spans keep the publisher's
 * internal Unicode spaces (U+00A0 nbsp, U+2009 thin, U+202F narrow-nbsp, …)
 * exactly as the embedded font's ToUnicode maps them. One such char mid-span
 * used to desync an exact walk for the REST of the sentence — measured: a
 * single nbsp left 6 of 7 tokens unmapped, their highlight boxes at (0,0),
 * i.e. every following word visibly "skipped". Comparing only non-whitespace
 * chars makes the mapping immune to any whitespace divergence; the streams are
 * otherwise identical by construction (manifest text is the span join).
 *
 * Truncated sentences (extractor cap) simply consume a prefix of the entries;
 * surplus span chars are ignored. Mismatched text chars are counted, never
 * fatal — callers interpolate boxes for unmapped tokens.
 */
export function mapSentenceChars(
  text: string,
  spans: SpanLike[],
  from: number,
  to: number,
  exclude?: Set<number>,
): { map: (CharRef | null)[]; unmappedChars: number } {
  const entries: CharRef[] = [];
  const chars: string[] = [];
  for (let i = Math.max(0, from); i <= to && i < spans.length; i++) {
    if (exclude?.has(i)) continue; // page furniture (header/footer/page no.) — never in sentence text
    const sp = spans[i];
    for (let c = 0; c < sp.str.length; c++) {
      if (!isWs(sp.str[c])) {
        entries.push({ si: i, off: c });
        chars.push(sp.str[c]);
      }
    }
  }
  const map: (CharRef | null)[] = new Array(text.length).fill(null);
  let unmappedChars = 0;
  let e = 0;
  for (let t = 0; t < text.length; t++) {
    const ch = text[t];
    if (isWs(ch)) continue;
    if (e < entries.length && chars[e] === ch) {
      map[t] = entries[e];
      e++;
      continue;
    }
    // bounded resync: find this char a little ahead (cover of drifted items)
    let j = e;
    while (j < entries.length && j - e < 24 && chars[j] !== ch) j++;
    if (j < entries.length && chars[j] === ch) {
      unmappedChars += j - e; // skipped span chars
      map[t] = entries[j];
      e = j + 1;
    } else {
      unmappedChars++;
    }
  }
  return { map, unmappedChars };
}
