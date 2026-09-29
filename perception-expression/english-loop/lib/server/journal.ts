/**
 * Session journal — JSONL now, Postgres-ready interface later.
 * Persists: turns (transcripts), chip events, latency metrics.
 * Raw audio is NEVER persisted (privacy by design, see ARCHITECTURE_OPTION_C.md §9).
 */
import { promises as fs } from "fs";
import path from "path";
import type { MetricsRecord, TurnRecord } from "@/lib/shared/types";

const JOURNAL_DIR = process.env.SPEAKFLOW_JOURNAL_DIR ?? "./data/journal";

/** Journal file path for a session (sanitized). Exported for the debrief reader. */
export function journalFileFor(sessionId: string, kind: "turns" | "metrics"): string {
  const safe = sessionId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(JOURNAL_DIR, `${safe}.${kind}.jsonl`);
}

/** Append one JSON line (mkdir -p first). Shared with the TALK history layer. */
export async function appendJsonl(file: string, line: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, JSON.stringify(line) + "\n", "utf8");
}

export async function recordTurn(rec: TurnRecord): Promise<void> {
  await appendJsonl(journalFileFor(rec.sessionId, "turns"), rec);
}

export async function recordMetric(rec: MetricsRecord): Promise<void> {
  await appendJsonl(journalFileFor(rec.sessionId, "metrics"), rec);
}
