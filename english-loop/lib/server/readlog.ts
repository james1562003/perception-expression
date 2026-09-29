/**
 * READ analytics log — append-only JSONL via the house pattern (journal's
 * appendJsonl). One line per flushed reading interval (5-min tick + book
 * close), so an abrupt tab close loses at most one interval. The shelf
 * summary is a single reduce.
 */
import { promises as fs } from "fs";
import path from "path";
import type { ReadLogLine, ReadLogSummary } from "@/lib/shared/types";
import { appendJsonl } from "./journal";

const FILE = path.join(process.cwd(), "data", "reading_log.jsonl");
const DAY_MS = 86_400_000;

export async function appendReadLog(line: ReadLogLine): Promise<void> {
  await appendJsonl(FILE, line);
}

async function readLines(): Promise<ReadLogLine[]> {
  let raw: string;
  try {
    raw = await fs.readFile(FILE, "utf8");
  } catch {
    return [];
  }
  const out: ReadLogLine[] = [];
  for (const l of raw.split("\n")) {
    if (!l) continue;
    try {
      const r = JSON.parse(l) as ReadLogLine;
      if (r && typeof r.ts === "number" && typeof r.book === "string") out.push(r);
    } catch {
      /* skip malformed line */
    }
  }
  return out;
}

export async function summarizeReadLog(now: number): Promise<ReadLogSummary> {
  const lines = await readLines();
  const weekAgo = now - 7 * DAY_MS;
  let weekMinutes = 0;
  let weekWords = 0;
  const books: Record<string, { coverage: number; ts: number }> = {};
  const days = new Set<string>();
  for (const l of lines) {
    days.add(new Date(l.ts).toISOString().slice(0, 10));
    if (l.ts >= weekAgo) {
      weekMinutes += l.minutes;
      weekWords += l.words;
    }
    const b = books[l.book];
    if (!b || l.ts >= b.ts) books[l.book] = { coverage: l.coverage, ts: l.ts };
  }
  // Streak: consecutive calendar days backwards from today; today not yet
  // required (the streak survives until the first missed *previous* day).
  let streak = 0;
  for (let d = 0; d < 3650; d++) {
    const key = new Date(now - d * DAY_MS).toISOString().slice(0, 10);
    if (days.has(key)) streak++;
    else if (d === 0) continue;
    else break;
  }
  return { streak, weekMinutes: Math.round(weekMinutes), weekWords, books };
}
