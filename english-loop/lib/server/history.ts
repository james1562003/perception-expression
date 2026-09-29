/**
 * TALK history — the engine's memory: one append-only JSONL line per completed
 * chat (later steps append rating/debrief lines). Never rewritten, gitignored.
 * Same privacy posture as the journal: no audio, transcripts stay per-session.
 */
import { promises as fs } from "fs";
import path from "path";
import type { HistoryLine, HistorySummary, ScenarioStat } from "@/lib/shared/types";
import { appendJsonl } from "./journal";

const FILE = path.join(process.cwd(), "data", "talk_history.jsonl");

export async function appendHistory(line: HistoryLine): Promise<void> {
  await appendJsonl(FILE, line);
}

/** All history lines in file order; malformed lines are skipped. */
export async function readHistory(): Promise<HistoryLine[]> {
  let raw: string;
  try {
    raw = await fs.readFile(FILE, "utf8");
  } catch {
    return [];
  }
  const out: HistoryLine[] = [];
  for (const l of raw.split("\n")) {
    if (!l) continue;
    try {
      out.push(JSON.parse(l) as HistoryLine);
    } catch {
      /* skip malformed line */
    }
  }
  return out;
}

/**
 * One reduce over the full history: global summary (band EMA over rated chats,
 * file order) + per-scenario stats for one pack (scenario ids are pack-scoped).
 */
export function summarize(
  lines: HistoryLine[],
  now: number,
  packId: string,
): { summary: HistorySummary; scenarios: Record<string, ScenarioStat> } {
  const rating = new Map<number, number>();
  let weakTags: string[] | undefined;
  for (const l of lines) {
    if (l.kind === "rating") rating.set(l.chatTs, l.value); // file order → last wins
    else if (l.kind === "debrief") weakTags = l.tags; // latest debrief drives tagFit
  }
  const round1 = (x: number) => Math.round(x * 10) / 10;
  const weekAgo = now - 7 * 86_400_000;
  let band = 2;
  let rSum = 0;
  let rN = 0;
  let chats7d = 0;
  const acc = new Map<string, { lastTs: number; n: number; rSum: number; rN: number }>();
  for (const l of lines) {
    if (l.kind !== "chat") continue;
    if (l.ts >= weekAgo) chats7d++;
    const v = rating.get(l.ts);
    if (v !== undefined) {
      band = Math.min(4, Math.max(1, v === 5 ? band + 1 : v <= 2 ? band - 1 : band));
      rSum += v;
      rN++;
    }
    if (l.packId !== packId) continue;
    let a = acc.get(l.scenarioId);
    if (!a) acc.set(l.scenarioId, (a = { lastTs: 0, n: 0, rSum: 0, rN: 0 }));
    a.lastTs = Math.max(a.lastTs, l.ts);
    a.n++;
    if (v !== undefined) {
      a.rSum += v;
      a.rN++;
    }
  }
  const scenarios: Record<string, ScenarioStat> = {};
  for (const [id, a] of acc) {
    scenarios[id] = { lastTs: a.lastTs, n: a.n, ...(a.rN ? { avgRating: round1(a.rSum / a.rN) } : {}) };
  }
  return {
    summary: {
      chats7d,
      band,
      ...(rN ? { avgRating: round1(rSum / rN) } : {}),
      ...(weakTags?.length ? { weakTags } : {}),
    },
    scenarios,
  };
}
