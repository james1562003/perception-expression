
/* v5.2.2 · THE APPENDIX-ROW GENERATOR — regenerates the "Use in this plan"
   column of the protocol appendix (protocol_extracted.txt) from the SINGLE
   fact generator (app/src/lib/equipmentFacts.ts). No row is hand-typed:
   the script bundles the TypeScript generator with esbuild (the same
   toolchain the engine suite's bundle uses), imports it, and rewrites each
   of the 26 rows as `<id><canonical name><appendixCell(id)>`. The byte-exact
   canonical names come from the module (fixture-guarded elsewhere), so
   item 6's row keeps the true U+2011 in the text source; the PDF's WinAnsi
   render-layer substitution for it remains the documented class-b exception.

   Usage: node app/scripts/gen-appendix-usage.mjs   (writes protocol_extracted.txt)
   Requires app/node_modules (esbuild). Idempotent: re-running produces the
   same bytes. The engine suite's §79 appendix-fact guard re-derives every
   row independently from planner.json and asserts the file matches — a
   drifted row fails the build. */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const ROOT = join(APP, "..");
const TARGET = join(ROOT, "protocol_extracted.txt");

/* 1 · bundle the generator (esbuild resolves the @/ alias via app/tsconfig) */
const tmp = mkdtempSync(join(tmpdir(), "eq-facts-"));
const bundlePath = join(tmp, "equipmentFacts.bundle.mjs");
execFileSync(join(APP, "node_modules", ".bin", "esbuild"), [
  join(APP, "src", "lib", "equipmentFacts.ts"),
  "--bundle", "--format=esm", "--platform=node",
  `--outfile=${bundlePath}`, "--loader:.json=json",
], { stdio: "inherit", cwd: APP });

const { appendixCell } = await import(`file://${bundlePath}`);

/* the canonical names come from the ORACLE fixture (the sole permitted
   name-literal outside the canonical module) — the generator module does
   not re-export the list, and the gen script must not re-type names. */
const FIXTURE = JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "canonical-equipment.json"), "utf8"));
const ITEMS = FIXTURE.items.map((i) => ({ id: i.id, name: i.name }));

/* 2 · rewrite the 26 appendix rows */
const doc = readFileSync(TARGET, "utf8");
const lines = doc.split("\n");
let rewritten = 0;
const start = lines.findIndex((l) => l.startsWith("APPENDIX — EQUIPMENT WHITELIST"));
if (start < 0) throw new Error("the appendix section was not found");
for (let i = start; i < lines.length; i++) {
  const item = ITEMS.find((e) => lines[i].startsWith(`${e.id}${e.name}`));
  if (!item) continue;
  const cell = appendixCell(item.id);
  lines[i] = `${item.id}${item.name}${cell}`;
  rewritten++;
}
if (rewritten !== 26) throw new Error(`expected 26 appendix rows, rewrote ${rewritten}`);

/* 3 · verify the row for #6 still carries the true U+2011 (text-source contract) */
const six = lines.find((l) => l.startsWith("6chest\u2011supported row machine"));
if (!six) throw new Error("item 6's row lost its true U+2011 — refusing to write");

writeFileSync(TARGET, lines.join("\n"));
console.log(`regenerated ${rewritten} appendix rows in protocol_extracted.txt (item 6 keeps U+2011)`);
console.log(`  #24 row: ${lines.find((l) => l.startsWith("24Commercial Smith"))}`);
