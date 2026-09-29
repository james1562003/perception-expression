/**
 * Deck packs + talk shape config (house pattern: runtime-read JSON, regenerate
 * with defaults). Pack roots, later wins on id collision:
 *   data/packs/        shipped, goal-agnostic packs (open-source safe)
 *   data/packs-local/  personal packs (gitignored)
 */
import { promises as fs } from "fs";
import path from "path";
import { RENEW_AT_MS } from "@/lib/shared/config";
import type { DeckPack, PackMeta, TalkShape } from "@/lib/shared/types";

const PACK_DIRS = ["data/packs", "data/packs-local"].map((d) => path.join(process.cwd(), d));
const CONFIG = path.join(process.cwd(), "data", "corpus", "talk_config.json");

const SHAPE_DEFAULTS: TalkShape = {
  chatMinutes: 12,
  breakMinutes: 3,
  chatsPerBlock: 6,
  grandBreakMinutes: 6,
  breakAfterChats: [2, 4],
};

/**
 * I1 guard: chatMinutes < RENEW_AT_MS < 15-min API cap — impossible to violate
 * from any config file (talk_config.json or pack.shape): every value is finite-
 * checked, range-clamped, and breakAfterChats filtered into 1..chatsPerBlock-1.
 */
export function clampShape(raw: Record<string, unknown> | null): TalkShape {
  const num = (v: unknown, d: number, lo: number, hi: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(v, lo), hi) : d;
  const maxChat = RENEW_AT_MS / 60_000 - 1; // 13 — strict margin under the 14-min renewal
  if (typeof raw?.chatMinutes === "number" && raw.chatMinutes > maxChat) {
    console.warn(`[packs] chatMinutes ${raw.chatMinutes} clamped to ${maxChat} (I1: chat < renewal < API cap)`);
  }
  const chatsPerBlock = Math.round(num(raw?.chatsPerBlock, SHAPE_DEFAULTS.chatsPerBlock, 1, 12));
  const after = Array.isArray(raw?.breakAfterChats) ? raw.breakAfterChats : SHAPE_DEFAULTS.breakAfterChats;
  return {
    chatMinutes: num(raw?.chatMinutes, SHAPE_DEFAULTS.chatMinutes, 0.05, maxChat),
    breakMinutes: num(raw?.breakMinutes, SHAPE_DEFAULTS.breakMinutes, 0, 60),
    chatsPerBlock,
    grandBreakMinutes: num(raw?.grandBreakMinutes, SHAPE_DEFAULTS.grandBreakMinutes, 0, 60),
    breakAfterChats: after.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n < chatsPerBlock),
  };
}

type CfgRead = { cfg: Record<string, unknown> | null; err: null | "ENOENT" | "SYNTAX" | "IO" };

/**
 * Last successfully-read config. A transient I/O fault (flaky/remounted drive)
 * serves this instead of bare defaults, so maturity gating and shape can never
 * flicker mid-request — the 2026-09-22 incident, second hardening pass.
 */
let lastGood: Record<string, unknown> | null = null;

/** One raw config read, classified: missing vs corrupt vs transient I/O error. */
async function readOnce(): Promise<CfgRead> {
  try {
    const j: unknown = JSON.parse(await fs.readFile(CONFIG, "utf8"));
    if (typeof j !== "object" || j === null || Array.isArray(j)) return { cfg: null, err: "SYNTAX" };
    return { cfg: j as Record<string, unknown>, err: null };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { cfg: null, err: "ENOENT" };
    if (e instanceof SyntaxError) return { cfg: null, err: "SYNTAX" };
    return { cfg: null, err: "IO" };
  }
}

const writeDefaults = () =>
  fs.writeFile(CONFIG, JSON.stringify(SHAPE_DEFAULTS, null, 2) + "\n").catch(() => {});

/**
 * Config for serving. Genuinely missing/corrupt file → regenerate (documented
 * behavior). Transient I/O error → serve the last known-good config (or defaults
 * on a cold server), file untouched. hardened 2026-09-22.
 */
export async function readConfig(): Promise<Record<string, unknown>> {
  let r = await readOnce();
  if (r.err === "IO") r = await readOnce(); // unstable drive: one retry before concluding
  if (r.cfg) {
    lastGood = r.cfg;
    return r.cfg;
  }
  if (r.err === "IO") {
    if (lastGood) return lastGood;
    console.error("[packs] talk_config unreadable (I/O) and no cached config — serving defaults, file untouched");
    return { ...SHAPE_DEFAULTS };
  }
  lastGood = null;
  await writeDefaults();
  return { ...SHAPE_DEFAULTS };
}

/** Load every valid pack; malformed files are skipped with a log line. */
export async function listPacks(allowMature: boolean): Promise<DeckPack[]> {
  const out: DeckPack[] = [];
  for (const dir of PACK_DIRS) {
    let files: string[];
    try {
      files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
    } catch {
      continue; // pack root absent — fine (fresh clone has data/packs only)
    }
    for (const f of files) {
      try {
        const p = JSON.parse(await fs.readFile(path.join(dir, f), "utf8")) as DeckPack;
        if (p?.schema !== 1 || typeof p.id !== "string" || !Array.isArray(p.slots) || !Array.isArray(p.scenarios)) {
          throw new Error("not a schema-1 pack");
        }
        if (!allowMature && (p.maturity ?? "general") !== "general") continue; // publishing safety (§4)
        p.scenarios = p.scenarios
          .filter((s) => s && typeof s.id === "string" && typeof s.text === "string" && s.text.trim())
          .map((s) => ({
            ...s,
            cat: String(s.cat ?? ""),
            tier: Number(s.tier) || 1,
            title: String(s.title ?? s.id),
          }));
        const i = out.findIndex((x) => x.id === p.id);
        if (i >= 0) out[i] = p;
        else out.push(p);
      } catch (err) {
        console.error(`[packs] skipped ${path.join(dir, f)}:`, (err as Error).message);
      }
    }
  }
  return out;
}

export const packMeta = (p: DeckPack): PackMeta => ({
  id: p.id,
  title: p.title,
  description: p.description,
  maturity: p.maturity ?? "general",
  scenarioCount: p.scenarios.length,
});
