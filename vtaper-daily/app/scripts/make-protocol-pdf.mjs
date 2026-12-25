
/* Regenerates the V-Taper protocol PDF from the authoritative text sources.
   Zero dependencies (node core only) — same hand-rolled style as make-icons.mjs.
   Usage: node app/scripts/make-protocol-pdf.mjs

   Sources (repo root):
     protocol_extracted.txt  — the reconciled LIVE text (C3/C4 generated from
                                planner.json by scripts/reconcile_doc.py; the
                                v2.0 history sections are rendered as history)
     pdf_addendum.txt        — the adaptive-system front matter (v4.2 through v5.2.0)

   Output:
     app/public/docs/V-Taper_12-Month_Protocol.pdf  (also copied by `next build`
     into app/out/docs/ — the exact URL the PWA's Rules → Source link points at)

   PDF format: hand-rolled PDF 1.4 writer — catalog/pages tree, base-14
   Helvetica fonts (WinAnsiEncoding), zlib-compressed content streams
   (node:zlib — no external deps), computed xref table, footer pagination. */
import { deflateSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)); // app/scripts
const APP = join(HERE, "..");                         // app/
const ROOT = join(APP, "..");                         // repo root
const SRC_MAIN = join(ROOT, "protocol_extracted.txt");
const SRC_ADDENDUM = join(ROOT, "pdf_addendum.txt");
const OUT = join(APP, "public", "docs", "V-Taper_12-Month_Protocol.pdf");

const BUILD_DATE = "2026-12-25"; // generation date stamped on the cover
/* ---------- page geometry ---------- */
const PW = 595.28, PH = 841.89;       // A4
const ML = 56, MR = 56, MT = 64, MB = 70;
const CW = PW - ML - MR;             // 483.28 usable width
const BODY = 8.6, LEAD = 11.2;
const H1 = 10.5, H2 = 9.6;

/* ---------- Helvetica widths (/1000), ASCII + WinAnsi extras ---------- */
const W = new Array(256).fill(556);
{
  const set = {
    0x20: 278, 0x21: 278, 0x22: 355, 0x23: 556, 0x24: 556, 0x25: 889, 0x26: 667,
    0x27: 222, 0x28: 333, 0x29: 333, 0x2a: 389, 0x2b: 584, 0x2c: 278, 0x2d: 333,
    0x2e: 278, 0x2f: 278, 0x3a: 278, 0x3b: 278, 0x3c: 584, 0x3d: 584, 0x3e: 584,
    0x3f: 556, 0x40: 1015, 0x41: 667, 0x42: 667, 0x43: 722, 0x44: 722, 0x45: 667,
    0x46: 611, 0x47: 778, 0x48: 722, 0x49: 278, 0x4a: 500, 0x4b: 667, 0x4c: 556,
    0x4d: 833, 0x4e: 722, 0x4f: 778, 0x50: 667, 0x51: 778, 0x52: 722, 0x53: 667,
    0x54: 611, 0x55: 722, 0x56: 667, 0x57: 944, 0x58: 667, 0x59: 667, 0x5a: 611,
    0x5b: 278, 0x5c: 278, 0x5d: 278, 0x5e: 469, 0x5f: 556, 0x60: 333,
    0x61: 556, 0x62: 556, 0x63: 500, 0x64: 556, 0x65: 556, 0x66: 278, 0x67: 556,
    0x68: 556, 0x69: 222, 0x6a: 222, 0x6b: 500, 0x6c: 222, 0x6d: 833, 0x6e: 556,
    0x6f: 556, 0x70: 556, 0x71: 556, 0x72: 333, 0x73: 500, 0x74: 278, 0x75: 556,
    0x76: 500, 0x77: 722, 0x78: 500, 0x79: 500, 0x7a: 500, 0x7b: 334, 0x7c: 260,
    0x7d: 334, 0x7e: 584,
    0x85: 1000, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556,
    0x97: 1000, 0x99: 990, 0xa9: 737, 0xb0: 400, 0xb1: 584, 0xb2: 333, 0xb3: 333,
    0xb7: 278, 0xd7: 584, 0xf7: 584, 0xbc: 834, 0xbd: 834, 0xbe: 834,
  };
  for (let i = 0x30; i <= 0x39; i++) set[i] = 556;
  for (const [k, v] of Object.entries(set)) W[k] = v;
}

/* ---------- Unicode → WinAnsi byte mapping ---------- */
const MAP = {
  0x2013: "\u0096", 0x2014: "\u0097", 0x2018: "\u0091", 0x2019: "\u0092",
  0x201c: "\u0093", 0x201d: "\u0094", 0x2026: "\u0085", 0x2022: "\u0095",
  0x2212: "-", 0x2011: "-", 0x2010: "-", 0x00a0: " ",
  0x2192: "->", 0x2265: ">=", 0x2264: "<=", 0x2248: "~", 0x2260: "!=",
  0x2191: "up", 0x2193: "down", 0x2194: "<->", 0x0394: "delta",
  0x2713: "OK", 0x2705: "OK", 0x2642: "(m)", 0x2640: "(f)", 0x2122: "\u0099",
};
const unmapped = new Set();
function toWinAnsi(str) {
  let out = "";
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp <= 0xff) out += ch;            // ASCII + Latin-1 pass-through
    else if (MAP[cp] !== undefined) out += MAP[cp];      // known transliterations
    else { unmapped.add(ch); out += "?"; }              // honest fallback
  }
  return out;
}

/* ---------- text measurement ---------- */
function strW(text, size, bold) {
  let w = 0;
  for (let i = 0; i < text.length; i++) w += W[text.charCodeAt(i)] ?? 556;
  return (w / 1000) * size * (bold ? 1.1 : 1.0);
}
function esc(text) {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/* ---------- source loading & line classification ---------- */
const SKIP_ARTIFACT = /^V-Taper 12-Month Protocol · v2\.0 · page \d+\s*$/;

function isHeading(line) {
  if (/^C\d+\. /.test(line)) return 1;
  if (/^SECTION [A-Z]/.test(line)) return 1;
  if (/^APPENDIX/.test(line)) return 1;
  if (/^[A-Z]\d\. /.test(line)) return 1;
  if (/^M(1–3|4–7|8–11|12) · /.test(line)) return 2;
  if (/^(DELOAD WEEKS|NO FULL DELOAD)/.test(line)) return 2;
  if (/^(v\d(\.\d+)? )?[A-Z0-9][A-Z0-9 \-·&':()/.]+$/.test(line) && line.length <= 52)
    return 2; // ALL-CAPS sub-headings (incl. "v4.2 CONSISTENCY … (this edition)")
  return 0;
}

function wrapLine(text, size, bold) {
  // greedy word wrap; a single token longer than the width is hard-split
  const words = text.split(" ");
  const lines = [];
  let cur = "";
  for (const word of words) {
    if (!word) { cur += " "; continue; }
    const cand = cur ? cur + " " + word : word;
    if (strW(cand, size, bold) <= CW) { cur = cand; continue; }
    if (cur) lines.push(cur);
    if (strW(word, size, bold) > CW) {          // hard-split an overlong token
      let piece = "";
      for (const ch of word) {
        if (strW(piece + ch, size, bold) > CW) { lines.push(piece); piece = ch; }
        else piece += ch;
      }
      cur = piece;
    } else cur = word;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

/* visual line stream: { text, font, size, gapBefore } */
const items = [];

/* explicit builder */
function push(srcLine) {
  const h = isHeading(srcLine);
  const size = h === 1 ? H1 : h === 2 ? H2 : BODY;
  const font = h ? "F2" : "F1";
  const visual = wrapLine(toWinAnsi(srcLine), size, !!h);
  visual.forEach((v, i) => {
    const gap = i === 0 ? (h === 1 ? 7 : h === 2 ? 5 : 0) : 0;
    items.push({ text: v, font, size, gapBefore: gap });
  });
}

const addendum = readFileSync(SRC_ADDENDUM, "utf8");
const mainTxt = readFileSync(SRC_MAIN, "utf8");

for (const line of addendum.split("\n")) push(line);
items.push({ pageBreak: true });
for (const line of mainTxt.split("\n")) {
  if (SKIP_ARTIFACT.test(line.trim())) continue; // old pagination artifacts
  if (line.trim() === "") items.push({ blank: true });
  else push(line);
}

/* ---------- pagination ---------- */
function paginate(items) {
  const pages = [];
  let cur = [], y = PH - MT;
  for (const it of items) {
    if (it.pageBreak) { if (cur.length) pages.push(cur); cur = []; continue; }
    if (it.blank) { y -= LEAD * 0.55; continue; }
    const step = LEAD + (it.gapBefore || 0);
    if (y - step < MB) { pages.push(cur); cur = []; y = PH - MT; }
    y -= step;
    cur.push({ ...it, y });
  }
  if (cur.length) pages.push(cur);
  return pages;
}

/* ---------- content-stream building ---------- */
function opText(x, y, text, font, size) {
  return `BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${esc(text)}) Tj ET\n`;
}
function pageOps(lines, pageNo, pageTotal, cover) {
  let ops = "";
  if (!cover) {
    ops += `0.45 g\n`;
    ops += opText(ML, 40, "V-Taper 12-Month Protocol — Text Edition (growth, v5.2.2)", "F3", 7);
    const label = `page ${pageNo} / ${pageTotal}`;
    const w = strW(label, 7, false);
    ops += opText(PW - MR - w, 40, label, "F3", 7);
    ops += `0 g\n`;
    ops += `0.6 w ${ML} 52 m ${PW - MR} 52 l S\n`;
  }
  for (const l of lines) ops += opText(ML, l.y, l.text, l.font, l.size);
  return ops;
}

/* cover: composed independently of the text stream */
function coverLines() {
  const out = [];
  const cx = (text, size, bold) => ML + (CW - strW(text, size, bold)) / 2;
  out.push({ text: "V-TAPER", font: "F2", size: 42, y: 620, x: cx("V-TAPER", 42, true) });
  out.push({ text: "12-MONTH PROTOCOL", font: "F2", size: 17, y: 585, x: cx("12-MONTH PROTOCOL", 17, true) });
  out.push({ text: "Text Edition · growth edition (v5.2.2) · machine-first equipment whitelist v2.1", font: "F1", size: 10, y: 545, x: 0 });
  out.push({ text: "Live training tables (C3/C4) byte-derived from planner.json — weekly working-set totals 113 / 144 / 144 / 102", font: "F1", size: 9, y: 520, x: 0 });
  out.push({ text: "Sources: protocol_extracted.txt (reconciled live text) + pdf_addendum.txt", font: "F1", size: 9, y: 495, x: 0 });
  out.push({ text: `Generated ${BUILD_DATE} by app/scripts/make-protocol-pdf.mjs — zero dependencies`, font: "F3", size: 8.5, y: 470, x: 0 });
  out.push({ text: "Served by the V-Taper Daily PWA at /docs/V-Taper_12-Month_Protocol.pdf", font: "F3", size: 8.5, y: 445, x: 0 });
  return out;
}

/* two-pass: paginate without cover, then with footers (footer needs pageTotal) */
let pages = paginate(items);
const cover = coverLines();
const total = pages.length + 1; // + cover

function coverOps() {
  let ops = "";
  ops += `0.6 w ${ML} 660 m ${PW - MR} 660 l S\n`;
  for (const c of cover) ops += opText(c.x === 0 ? ML : c.x, c.y, c.text, c.font, c.size);
  ops += `0.6 w ${ML} 415 m ${PW - MR} 415 l S\n`;
  return ops;
}

/* ---------- PDF object assembly ---------- */
const objs = []; // {id, bytes}
function addObj(id, bytes) { objs[id] = bytes; }

const FONT_IDS = { F1: 3, F2: 4, F3: 5 };
addObj(1, Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"));
const kids = [];
for (let i = 0; i < total; i++) kids.push(`${7 + i * 2} 0 R`);
addObj(2, Buffer.from(`<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${total} >>`));
addObj(3, Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"));
addObj(4, Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"));
addObj(5, Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>"));
addObj(6, Buffer.from(
  `<< /Title (${esc(toWinAnsi("V-Taper 12-Month Protocol - Text Edition, growth v5.2.2"))}) ` +
  `/Producer (${esc(toWinAnsi("app/scripts/make-protocol-pdf.mjs - zero-dep PDF writer"))}) ` +
  `/CreationDate (D:20261221000000Z) >>`, "latin1"));

let nextId = 7;
const pageRefs = [];
{
  // cover
  const comp = deflateSync(Buffer.from(coverOps(), "latin1"));
  const pageId = nextId++, contId = nextId++;
  pageRefs.push(pageId);
  addObj(pageId, Buffer.from(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contId} 0 R >>`));
  objs[contId] = Buffer.concat([
    Buffer.from(`<< /Length ${comp.length} /Filter /FlateDecode >>stream\n`, "latin1"),
    comp,
    Buffer.from("\nendstream", "latin1"),
  ]);
  // text pages
  for (let p = 0; p < pages.length; p++) {
    const content = pageOps(pages[p], p + 2, total, false);
    const comp = deflateSync(Buffer.from(content, "latin1"));
    const pageId = nextId++, contId = nextId++;
    pageRefs.push(pageId);
    addObj(pageId, Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contId} 0 R >>`));
    objs[contId] = Buffer.concat([
      Buffer.from(`<< /Length ${comp.length} /Filter /FlateDecode >>stream\n`, "latin1"),
      comp,
      Buffer.from("\nendstream", "latin1"),
    ]);
  }
}

/* serialize */
const chunks = [];
const offsets = [];
let pos = 0;
function emit(buf) { chunks.push(buf); pos += buf.length; }

emit(Buffer.from("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n", "latin1"));
for (let id = 1; id < nextId; id++) {
  offsets[id] = pos;
  emit(Buffer.from(`${id} 0 obj\n`, "latin1"));
  emit(objs[id]);
  emit(Buffer.from("\nendobj\n", "latin1"));
}
const xrefPos = pos;
let xref = `xref\n0 ${nextId}\n0000000000 65535 f \n`;
for (let id = 1; id < nextId; id++) {
  xref += String(offsets[id]).padStart(10, "0") + " 00000 n \n";
}
emit(Buffer.from(xref, "latin1"));
emit(Buffer.from(`trailer << /Size ${nextId} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`, "latin1"));

const pdf = Buffer.concat(chunks);
writeFileSync(OUT, pdf);

if (unmapped.size) {
  console.log("WARNING — unmapped characters replaced with '?':", [...unmapped].join(" "));
}
console.log(`wrote ${OUT}`);
console.log(`  ${pdf.length} bytes · ${total} pages (1 cover + ${pages.length} text)`);
console.log(`  text lines rendered: ${items.length}`);
