/**
 * READ word memory — data/vocab.json, atomic tmp+rename writes.
 * st: 1 learning · 2 known (reached only via gradeWord graduation — there is
 * no manual known/ignore path); absent = new. Leitner `box` (0–4) drives
 * review dues via REVIEW_INTERVAL_DAYS; only grading moves `last` (status
 * edits/enrichment never reschedule). First read migrates the legacy
 * saved-word list (data/words.json) once, placeholder meanings dropped.
 */
import { promises as fs } from "fs";
import path from "path";
import { REVIEW_INTERVAL_DAYS } from "@/lib/shared/config";
import type { VocabRecord } from "@/lib/shared/types";

const FILE = path.join(process.cwd(), "data", "vocab.json");
const LEGACY = path.join(process.cwd(), "data", "words.json");

async function writeStore(v: Record<string, VocabRecord>): Promise<void> {
  const tmp = FILE + ".tmp";
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(tmp, JSON.stringify(v));
  await fs.rename(tmp, FILE);
}

export async function readVocab(): Promise<Record<string, VocabRecord>> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8"));
  } catch {
    /* missing/corrupt → migrate legacy list (or start empty) */
  }
  const now = Date.now();
  const out: Record<string, VocabRecord> = {};
  try {
    const legacy = JSON.parse(await fs.readFile(LEGACY, "utf8")) as {
      word?: string;
      meaning?: string;
      book?: string;
      page?: number;
      ts?: number;
    }[];
    for (const w of legacy) {
      const k = String(w.word ?? "").trim().toLowerCase();
      const mean = w.meaning && w.meaning !== "(no meaning available)" ? w.meaning.slice(0, 300) : undefined;
      if (k) out[k] = { st: 1, box: 0, first: w.ts || now, last: w.ts || now, hits: 1, mean, book: w.book || undefined, page: w.page || undefined };
    }
  } catch {
    /* no legacy file — start empty */
  }
  await writeStore(out).catch(() => {});
  return out;
}

/** Save / re-save as a learning card (the only manual status left). */
export async function setWord(
  word: string,
  extra: { ctx?: string; mean?: string; book?: string; page?: number },
): Promise<VocabRecord> {
  const v = await readVocab();
  const now = Date.now();
  const prev = v[word];
  const rec: VocabRecord = prev ?? { st: 1, box: 0, first: now, last: now, hits: 0 };
  if (!prev || prev.st !== 1) {
    rec.box = 0; // new or re-learning → fresh review cycle
    rec.last = now;
  }
  rec.st = 1;
  rec.hits++;
  if (extra.ctx !== undefined) rec.ctx = extra.ctx;
  if (extra.mean) rec.mean = extra.mean;
  if (extra.book !== undefined) rec.book = extra.book;
  if (extra.page !== undefined) rec.page = extra.page;
  v[word] = rec;
  await writeStore(v);
  return rec;
}

export async function gradeWord(word: string, act: "good" | "again"): Promise<VocabRecord | null> {
  const v = await readVocab();
  const rec = v[word];
  if (!rec) return null;
  if (act === "again") {
    rec.st = 1;
    rec.box = 0;
  } else if (rec.box >= REVIEW_INTERVAL_DAYS.length - 1) {
    rec.st = 2; // Leitner complete → known
  } else {
    rec.box++;
  }
  rec.last = Date.now();
  v[word] = rec;
  await writeStore(v);
  return rec;
}

export async function delWord(word: string): Promise<void> {
  const v = await readVocab();
  if (word in v) {
    delete v[word];
    await writeStore(v);
  }
}
