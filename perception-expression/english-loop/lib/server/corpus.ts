/**
 * Corpus + plan-state access shared by /api/corpus, /api/plan and /api/progress.
 *
 * The live line count of data/corpus/spoken_chunks.jsonl *is* the plan's N: it
 * is re-read on every request and never cached, so a Del (line removal) or an
 * owner re-import re-flows the whole Mon–Sat schedule immediately — no rank
 * list is ever stored anywhere.
 */
import { existsSync, promises as fs } from "fs";
import path from "path";
import type { CorpusSentence, DrillConfigShape, DrillCursor } from "@/lib/shared/types";
import { PLAN_VERSION, type Measurement } from "@/lib/shared/plan";
import { BREAK_MINUTES, DELAY_SECONDS_PER_WORD, FONT_SIZE, SESSION_MINUTES } from "@/lib/shared/defaults";
import { audioFileName } from "@/lib/server/store";

const DATA = () => path.join(process.cwd(), "data");
/** Plain-text master first; the legacy JSONL still works so an un-migrated tree runs. */
const CORPUS_CANDIDATES = ["corpus/sentences.txt", "corpus/spoken_chunks.jsonl"];

function corpusFile(): string {
  for (const rel of CORPUS_CANDIDATES) {
    const abs = path.join(DATA(), rel);
    if (existsSync(abs)) return abs;
  }
  return path.join(DATA(), CORPUS_CANDIDATES[0]);
}
/** Path of the master actually on disk (used for reads and for the Del rewrite). */
export const CORPUS_FILE = () => corpusFile();

/** One master line → its sentence. Accepts plain text or a legacy JSONL record. */
export function parseCorpusLine(line: string): string {
  const s = line.trim();
  if (s.startsWith("{") && s.endsWith("}")) {
    try {
      const rec = JSON.parse(s) as { text?: unknown };
      if (typeof rec.text === "string") return rec.text.trim();
    } catch {
      /* not JSON after all — fall through to the raw line */
    }
  }
  return s;
}
const DRILL_CONFIG_FILE = () => path.join(DATA(), "corpus/drill_config.json");
export const PROGRESS_FILE = () => path.join(DATA(), "progress.json");
const WEEK_PLAN_FILE = () => path.join(DATA(), "corpus/week_plan.json");
const AUDIO_DURATIONS_FILE = () => path.join(DATA(), "corpus/audio_durations.json");

/** Non-empty lines only — exactly what the plan counts as N. */
export async function readCorpusLines(): Promise<string[]> {
  return (await fs.readFile(CORPUS_FILE(), "utf8")).split("\n").filter(Boolean);
}

const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

/**
 * Parsed records. `rank` is the line number (always — a stored rank would go
 * stale on the first Del) and `words` is derived from the text, which is what the
 * echo-gap timing and the plan's estimates need.
 */
export async function readCorpus(): Promise<CorpusSentence[]> {
  const lines = await readCorpusLines();
  return lines.map((line, i) => {
    const text = parseCorpusLine(line);
    return { text, words: wordCount(text), rank: i };
  });
}

export async function readDrillConfig(): Promise<DrillConfigShape> {
  // One source of defaults (lib/shared/defaults.ts) — no numbers duplicated here.
  try {
    const cfg = JSON.parse(await fs.readFile(DRILL_CONFIG_FILE(), "utf8")) as Partial<DrillConfigShape>;
    return {
      delaySecondsPerWord: cfg.delaySecondsPerWord ?? DELAY_SECONDS_PER_WORD,
      sessionMinutes: cfg.sessionMinutes ?? SESSION_MINUTES,
      breakMinutes: cfg.breakMinutes ?? BREAK_MINUTES,
      fontSize: cfg.fontSize ?? FONT_SIZE,
    };
  } catch {
    return {
      delaySecondsPerWord: DELAY_SECONDS_PER_WORD,
      sessionMinutes: SESSION_MINUTES,
      breakMinutes: BREAK_MINUTES,
      fontSize: FONT_SIZE,
    };
  }
}

type AudioDurations = { byFile: Record<string, number>; measurement: Measurement };

/**
 * Measured MP3 durations, written by tools/measure_audio.py from the real files
 * in $STORE_PATH/audio. There is no modelled fallback and no baked-in total: if
 * the cache is absent, `null` is returned and every estimate in the app renders
 * as "—" (the schedule never needed durations — only the minutes column does).
 */
export async function readAudioDurations(): Promise<AudioDurations | null> {
  try {
    const raw = JSON.parse(await fs.readFile(AUDIO_DURATIONS_FILE(), "utf8")) as {
      measuredAt?: string;
      method?: string;
      store?: string;
      files?: number;
      totalSeconds?: number;
      missing?: number;
      durations?: Record<string, number>;
    };
    const byFile = raw.durations ?? {};
    const files = Object.keys(byFile).length;
    if (!files) return null;
    return {
      byFile,
      measurement: {
        measuredAt: raw.measuredAt ?? "",
        method: raw.method ?? "unknown",
        store: raw.store ?? "",
        files: raw.files ?? files,
        totalSeconds: raw.totalSeconds ?? Object.values(byFile).reduce((a, b) => a + b, 0),
        missing: raw.missing ?? 0,
      },
    };
  } catch {
    return null; // unmeasured → estimates are null, never invented
  }
}

/**
 * Align measured durations to corpus ranks (pygame filename rule), null on a
 * miss. Returns null — not an all-null array — when nothing is measured, so the
 * plan reports "unmeasured" instead of pricing every slice at zero.
 */
export function durationsForRank(
  records: CorpusSentence[],
  d: AudioDurations | null,
): (number | null)[] | null {
  if (!d) return null;
  return records.map((r) => {
    const secs = d.byFile[audioFileName(r.text)];
    return typeof secs === "number" && Number.isFinite(secs) ? secs : null;
  });
}

type ProgressFile = { drill: DrillCursor; books: Record<string, number> };

export async function readProgress(): Promise<ProgressFile> {
  try {
    const p = JSON.parse(await fs.readFile(PROGRESS_FILE(), "utf8")) as Partial<ProgressFile>;
    return {
      drill: {
        index: Number.isInteger(p.drill?.index) ? (p.drill?.index as number) : 0,
        date: typeof p.drill?.date === "string" ? p.drill?.date : undefined,
        d: Number.isInteger(p.drill?.d) ? p.drill?.d : undefined,
        loop: Number.isInteger(p.drill?.loop) ? p.drill?.loop : undefined,
        pos: Number.isInteger(p.drill?.pos) ? p.drill?.pos : undefined,
        dayComplete: p.drill?.dayComplete === true,
      },
      books: p.books && typeof p.books === "object" ? p.books : {},
    };
  } catch {
    // First run: seed the legacy cursor from the migrated drill_config index.
    let index = 0;
    try {
      const cfg = JSON.parse(await fs.readFile(DRILL_CONFIG_FILE(), "utf8")) as {
        progress?: { index?: number };
      };
      index = Number(cfg?.progress?.index ?? 0);
    } catch {
      /* no config yet */
    }
    return { drill: { index }, books: {} };
  }
}

export async function writeProgress(p: ProgressFile): Promise<void> {
  await fs.mkdir(DATA(), { recursive: true });
  await fs.writeFile(PROGRESS_FILE(), JSON.stringify(p));
}

/**
 * Status of the morning artifact written by tools/week_plan.py. The app never
 * *runs* from it (it derives from live N so a mid-day Del can't desync it) — it
 * only reports whether the planner has been run for today's N, which is how a
 * stale schedule becomes visible instead of silently wrong.
 */
export async function readPlannerStatus(n: number, monday: string): Promise<{
  present: boolean;
  matches: boolean;
  generatedAt?: string;
  planVersion?: number;
  n?: number;
  reason?: string;
}> {
  try {
    const raw = JSON.parse(await fs.readFile(WEEK_PLAN_FILE(), "utf8")) as {
      planVersion?: number;
      n?: number;
      monday?: string;
      generatedAt?: string;
    };
    const matches =
      raw.planVersion === PLAN_VERSION && raw.n === n && raw.monday === monday;
    return {
      present: true,
      matches,
      generatedAt: raw.generatedAt,
      planVersion: raw.planVersion,
      n: raw.n,
      reason: matches
        ? undefined
        : raw.planVersion !== PLAN_VERSION
          ? `planVersion ${raw.planVersion} ≠ ${PLAN_VERSION}`
          : raw.n !== n
            ? `stale N ${raw.n} ≠ live ${n} — re-run tools/week_plan.py`
            : `stale week ${raw.monday} ≠ ${monday} — re-run tools/week_plan.py`,
    };
  } catch {
    return { present: false, matches: false, reason: "no week_plan.json — run tools/week_plan.py" };
  }
}
