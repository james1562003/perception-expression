#!/usr/bin/env node
/**
 * extract_book_text.mjs — PDF → assist-reading manifest (READ voice assist).
 *
 * Reads $STORE_PATH/books/<name>.pdf with the repo's own pdfjs-dist (headless,
 * text layer only — nothing is rendered), splits each page's spans into
 * sentence units WITH span ranges, and writes
 * $STORE_PATH/book-audio/<slug>/manifest.json:
 *
 *   { book, voice: null, extractedAt, pages: [{ page, sentences:
 *       [{ text, words, from, to }] }] }
 *
 * The manifest is AUTHORITATIVE for sentence splitting: the READ client maps
 * `from`/`to` onto its own text-layer spans (same filter, same order) and
 * never re-splits, so extractor and viewer cannot drift. `voice` is filled at
 * download time by tools/book_audio.py (which also writes <slug>.audio.json).
 *
 * Sentence rules mirror the viewer's text layer: a new line starts on a
 * vertical gap > 0.6× font size or a horizontal gap > 0.15×; sentences end on
 * [.!?] plus optional closing quotes/brackets, or at page end.
 *
 * Usage: node tools/extract_book_text.mjs "My Book.pdf" [--store /path]
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const SENT_END = /[.!?]["'”’)\]]*$/;
/** Hard sentence cap — never cut mid-word (a mid-word slice makes edge-tts
 * speak a non-word: "…to the marke"). 1200 chars covers 120-word transcript
 * sentences (~900 chars) with headroom; the cut backs off to the last space. */
const SENT_MAX = 1200;

function resolveStore(argv) {
  const i = argv.indexOf("--store");
  if (i >= 0 && argv[i + 1]) return path.resolve(argv[i + 1]);
  if (process.env.STORE_PATH) return path.resolve(process.env.STORE_PATH);
  return null;
}

import { readFileSync } from "node:fs";
function storeFromEnvFile() {
  for (const f of [".env.local", ".env"]) {
    try {
      const m = /^STORE_PATH=(.+)$/m.exec(readFileSync(path.join(process.cwd(), f), "utf8"));
      if (m?.[1]?.trim()) return path.resolve(m[1].trim());
    } catch { /* absent */ }
  }
  return null;
}

/** MUST stay byte-identical to slug_of in tools/book_audio.py: strip .pdf,
 * collapse each RUN of non-[ASCII-word . -] characters to one underscore. */
export const slugOf = (name) => name.replace(/\.pdf$/i, "").replace(/[^\w.-]+/g, "_");

async function main() {
  const argv = process.argv.slice(2);
  const book = argv.find((a) => !a.startsWith("--"));
  if (!book) {
    console.error("usage: node tools/extract_book_text.mjs \"Book.pdf\" [--store /path]");
    return 1;
  }
  const store = resolveStore(argv) ?? storeFromEnvFile();
  if (!store) {
    console.error("STORE_PATH not found (--store, $STORE_PATH, .env.local)");
    return 1;
  }
  const pdfPath = path.join(store, "books", book);
  const data = new Uint8Array(await fs.readFile(pdfPath));
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({
    data,
    disableRange: true,
    disableStream: true,
    standardFontDataUrl: new URL("../node_modules/pdfjs-dist/standard_fonts/", import.meta.url).href,
  }).promise;

  const pages = [];
  let sentTotal = 0;
  let wordTotal = 0;
  let longest = 0;
  let furnitureTotal = 0;
  // Pass 1: collect every page's spans IN VIEWPORT COORDINATES — the exact
  // computation the READ viewer applies to its text layer (scale 1). The old
  // extractor used raw PDF transform coords, whose y-axis points UP: the
  // line-gap rule (Δy > 0.6·fs) could never fire, so every line break fused
  // words without a space ("the sameagain") — the TTS then spoke the fused
  // non-word and the fused token's box lived on the PREVIOUS line, leaving
  // line starts unhighlighted. Gap decisions are scale-invariant, so scale-1
  // viewport coords decide exactly like the viewer at fit scale.
  const pagesSpans = [];
  const pageHeights = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p);
    const tc = await pg.getTextContent();
    const vp = pg.getViewport({ scale: 1 });
    const spans = tc.items
      .filter((i) => typeof i.str === "string" && i.str.trim())
      .map((i) => {
        const [x, y] = vp.convertToViewportPoint(i.transform[4], i.transform[5]);
        const fs = i.height || i.transform[3] || 12;
        return { str: i.str, x, y: y - fs, fs, w: i.width || 0 };
      });
    pagesSpans.push(spans);
    pageHeights.push(vp.height);
  }
  // Pass 2: page furniture — running heads/feet (same string on many pages,
  // in the margin bands), bare margin page numbers, and tiny superscript
  // footnote markers. Furniture spans STAY in the span list (viewer indices
  // must not shift — `from`/`to` and the client's layer stay aligned; the
  // manifest carries the excluded indices so the client skips them too), but
  // they never join sentence text: they were being SPOKEN ALOUD ("DEATH AN
  // INSIDE STORY fourteen The road home…") and highlighted at the page edge.
  const seenPages = new Map();
  for (const spans of pagesSpans) {
    const onThisPage = new Set();
    for (const sp of spans) {
      const norm = sp.str.trim().replace(/\s+/g, " ").toLowerCase();
      if (!onThisPage.has(norm)) {
        onThisPage.add(norm);
        seenPages.set(norm, (seenPages.get(norm) ?? 0) + 1);
      }
    }
  }
  const numPages = pagesSpans.length;
  const repeatThreshold = Math.max(3, Math.ceil(0.4 * numPages));
  const furniturePerPage = pagesSpans.map((spans, pi) => {
    const H = pageHeights[pi] || 792;
    const fsList = spans.map((s) => s.fs).sort((a, b) => a - b);
    const medFs = fsList.length ? fsList[Math.floor(fsList.length / 2)] : 12;
    const out = [];
    spans.forEach((sp, i) => {
      const norm = sp.str.trim().replace(/\s+/g, " ").toLowerCase();
      const inMargin = sp.y < 0.15 * H || sp.y + sp.fs > 0.85 * H;
      const count = seenPages.get(norm) ?? 0;
      const repeats = count >= repeatThreshold || (numPages >= 2 && count === numPages);
      const isBareNumber = /^\d{1,4}$/.test(norm);
      const isFootnoteMark = /^\d{1,2}$/.test(norm) && sp.fs < 0.75 * medFs;
      if ((inMargin && (isBareNumber || repeats)) || isFootnoteMark) out.push(i);
    });
    return out;
  });
  // Pass 3: sentences per page (furniture skipped, absolute span indices kept).
  for (let pi = 0; pi < numPages; pi++) {
    const spans = pagesSpans[pi];
    const furn = new Set(furniturePerPage[pi]);
    furnitureTotal += furn.size;
    let lastBody = -1;
    spans.forEach((_, i) => {
      if (!furn.has(i)) lastBody = i;
    });
    const sentences = [];
    let buf = "";
    let from = 0;
    let prev = null;
    spans.forEach((sp, i) => {
      if (furn.has(i)) return;
      if (!buf) from = i;
      // Same rule, same coordinate space as the viewer's findSentence.
      const gap =
        prev !== null &&
        (sp.y - prev.y > prev.fs * 0.6 || sp.x - (prev.x + prev.w) > (prev.fs || 12) * 0.15);
      buf += (buf && gap ? " " : "") + sp.str;
      prev = sp;
      if (SENT_END.test(buf.trim()) || i === lastBody) {
        let text = buf.trim().replace(/\s+/g, " ");
        if (text.length > SENT_MAX) {
          text = text.slice(0, SENT_MAX);
          const cut = text.lastIndexOf(" ");
          if (cut > SENT_MAX * 0.75) text = text.slice(0, cut); // never mid-word
        }
        if (text) {
          const words = text.split(/\s+/).length;
          sentences.push({ text, words, from, to: i });
          sentTotal++;
          wordTotal += words;
          longest = Math.max(longest, words);
        }
        buf = "";
        prev = null;
      }
    });
    pages.push({ page: pi + 1, sentences, furniture: furniturePerPage[pi] });
  }
  await doc.destroy();

  const outDir = path.join(store, "book-audio", slugOf(book));
  await fs.mkdir(outDir, { recursive: true });
  const manifest = { book, voice: null, extractedAt: Date.now(), pages };
  const file = path.join(outDir, "manifest.json");
  await fs.writeFile(file + ".tmp", JSON.stringify(manifest));
  await fs.rename(file + ".tmp", file);
  console.log(
    `${book}: ${doc.numPages} pages · ${sentTotal} sentences · ${wordTotal.toLocaleString("en-US")} words · ` +
      `longest ${longest} words · ${furnitureTotal} furniture spans excluded → ` +
      path.relative(process.cwd(), file),
  );
  return 0;
}

process.exit(await main());
