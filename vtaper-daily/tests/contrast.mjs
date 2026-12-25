
/* v4.8.1 · Job 1.1 — the PERMANENT contrast gate.
   Parses app/src/app/globals.css, resolves the design tokens for BOTH themes
   (light :root + dark [data-theme="dark"]) and recomputes the WCAG 2.1
   contrast ratio for EVERY text/background pair the app actually renders.
   Nothing below 4.5:1 (normal text) or 3:1 (large text: >=24px regular or
   >=18.66px bold) is allowed to pass — contrast can never silently regress
   again, because this runs on every suite invocation.
   Standalone:  node tests/contrast.mjs      (prints the full matrix) */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CSS_PATH = join(ROOT, "app/src/app/globals.css");

/* ---------- WCAG 2.1 relative luminance & contrast ---------- */
function srgbChannelToLinear(c8) {
  const c = c8 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
export function relativeLuminance(hex) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((x) => x + x).join("") : h;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return 0.2126 * srgbChannelToLinear(r) + 0.7152 * srgbChannelToLinear(g) + 0.0722 * srgbChannelToLinear(b);
}
export function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/* ---------- globals.css token parsing (both themes) ---------- */
export function parseThemeTokens(css) {
  const grab = (blockRe) => {
    const m = css.match(blockRe);
    if (!m) return {};
    const toks = {};
    for (const [, name, value] of m[1].matchAll(/--([a-z-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*;/g)) {
      toks[name] = value;
    }
    return toks;
  };
  const light = grab(/:root\s*\{([^}]*)\}/);
  const darkRaw = grab(/\[data-theme="dark"\]\s*\{([^}]*)\}/);
  const dark = { ...light, ...darkRaw };
  return { light, dark };
}

/* The rendered text/background matrix, resolved from the CSS rules.
   fg/bg name design tokens; px/w describe the text so the 3:1 large-text
   exception is applied only where the CSS actually renders large text.
   Surface resolution: text sits on --bg (page), --card (cards — same value
   as bg in both themes), --fill (inverted solid surfaces). */
const PAIRS = [
  ["body", "fg", "bg", 16, 400],
  [" .muted / .small", "muted", "card", 16, 400],
  [" .kicker", "muted", "card", 10, 700],
  [" .wordmark small", "muted", "bg", 9, 500],
  [" .tab (inactive)", "muted", "bg", 10, 700],
  [" .tab.active", "bg", "fill", 10, 700],
  [" chip default", "fg", "card", 10.5, 800],
  [" chip.solid", "fill-fg", "fill", 10.5, 800],
  [" chip.outline-soft", "muted", "card", 10.5, 800],
  [" input::placeholder", "soft", "bg", 16, 400],
  [" input/select text", "fg", "bg", 16, 400],
  [" .sheet-head title", "fg", "bg", 13, 900],
  [" .wupill", "fill-fg", "fill", 11, 800],
  [" .covtable th", "muted", "card", 10.5, 800],
  [" .covtable td", "fg", "card", 12, 400],
  [" .covtable td b", "fg", "card", 13, 700],
  [" .logtable th (fg on fill)", "fill-fg", "fill", 10, 700],
  [" .logtable td", "fg", "card", 12.5, 400],
  [" .banner", "fg", "card", 12, 700],
  [" .opt text", "fg", "card", 13.5, 400],
  [" .opt .muted", "muted", "card", 12, 400],
  [" .exrow.done .exname (strike)", "strike", "card", 15, 700],
  [" .exrow.done .extarget (strike)", "strike", "card", 12, 400],
  [" .exrow.done .exmeta b (strike)", "strike", "card", 12, 700],
  [" .exmeta", "muted", "card", 12, 400],
  [" .exmeta b", "fg", "card", 12, 700],
  [" .accline text", "fg", "card", 12, 800],
  [" .accline-arrow", "muted", "card", 17, 400],
  [" .wupill-clock", "fill-fg", "fill", 20, 900],
  [" .rulelist li", "fg", "card", 13.5, 400],
  [" .btn", "fg", "card", 12, 800],
  [" .btn.solid", "fill-fg", "fill", 12, 800],
  [" .btn.ghost", "muted", "card", 12, 800],
  [" .stepper button", "fg", "bg", 20, 900],
  [" .stepper button:disabled", "soft", "bg", 20, 900],
  [" .seg button (off)", "fg", "bg", 12, 800],
  [" .seg button.on", "fill-fg", "fill", 12, 800],
  [" .daybtn", "fg", "bg", 11, 800],
  [" .daybtn.active", "fill-fg", "fill", 11, 800],
  [" .check.on glyph", "fill-fg", "fill", 14, 400],
  [" .macrogrid .k", "muted", "card", 10, 700],
  [" .field label", "muted", "card", 10, 800],
  [" .exdetail label", "muted", "card", 10, 700],
  [" .toast", "fill-fg", "fill", 12, 700],
  [" .card.solid title/body", "fill-fg", "fill", 12, 800],
  [" .filename / .filemeta", "fg", "card", 13, 700],
  [" .filesub", "muted", "card", 11.5, 400],
  [" .filebadge / glyph", "fg", "card", 9, 900],
  [" .rowline", "fg", "bg", 13.5, 400],
  [" .install-steps li", "fg", "card", 13.5, 400],
  [" details.acc summary", "fg", "card", 12, 800],
  [" .kcal", "fg", "bg", 40, 900],
];

const isLargeText = (px, weight) => px >= 24 || (weight >= 700 && px >= 18.66);

export function computeMatrix(cssText) {
  const { light, dark } = parseThemeTokens(cssText);
  const rows = [];
  for (const theme of ["light", "dark"]) {
    const tokens = theme === "light" ? light : dark;
    for (const [name, fgTok, bgTok, px, w] of PAIRS) {
      const fg = tokens[fgTok];
      const bg = tokens[bgTok];
      const ratio = fg && bg ? contrastRatio(fg, bg) : null;
      const need = isLargeText(px, w) ? 3 : 4.5;
      rows.push({
        theme, name, fgTok, bgTok, fg, bg, px, w,
        ratio: ratio == null ? null : Math.round(ratio * 100) / 100,
        need, pass: ratio != null && ratio >= need,
      });
    }
  }
  return rows;
}

export function runContrastGate() {
  const css = readFileSync(CSS_PATH, "utf8");
  const rows = computeMatrix(css);
  const failures = rows.filter((r) => !r.pass);
  return { rows, failures };
}

/* ---------- standalone pretty print ---------- */
if (import.meta.url === `file://${process.argv[1]}`) {
  const { rows, failures } = runContrastGate();
  for (const theme of ["light", "dark"]) {
    console.log(`\n=== theme: ${theme} ===`);
    for (const r of rows.filter((x) => x.theme === theme)) {
      console.log(
        `  ${r.pass ? "✓" : "✗ FAIL"} ${String(r.ratio).padStart(6)}:1  (need ${r.need})  ${r.name.padEnd(36)} ${r.fg} on ${r.bg}`
      );
    }
  }
  console.log(`\n${rows.length} pairs, ${failures.length} below threshold`);
  if (failures.length) {
    console.log("FAILURES:");
    failures.forEach((f) => console.log(`  [${f.theme}] ${f.name}: ${f.fg} on ${f.bg} = ${f.ratio}:1 (need ${f.need})`));
    process.exit(1);
  }
}
