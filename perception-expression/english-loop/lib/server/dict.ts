/**
 * Shared dictionary logic: two upstreams raced in parallel, each capped by
 * DICT_TIMEOUT_MS, plus a local cache (data/dict-cache.json). First success
 * wins and is cached — afterwards a lookup is a pure file read (offline-fast).
 * `mean` is the one-line formatted meaning+usage used by both the popup and
 * the saved-word records.
 *
 * Sources: Gemini Flash-Lite (existing key, strict-JSON entry) and the free
 * keyless Dictionary API. Neither may stall the popup: field logs showed
 * unbounded ~20 s TCP stalls surfacing as an eternal "…" in the reader, so
 * every fetch carries an abort cap and lookup() reports *why* a miss happened
 * ("gemini: … · free: …") for the UI to surface.
 */
import { promises as fs } from "fs";
import path from "path";
import { FALLBACK_MODEL, GENERATE_CONTENT_URL } from "@/lib/shared/config";

/** Per-upstream abort cap (ms); both sources race and the winner cancels the
 * loser — an unreachable upstream must never hold the selection popup hostage
 * (field logs: unbounded ~20 s stalls → eternal "…"). Deliberately local to
 * this module (same env-var contract as a central tunable would have) so the
 * dict path imports only long-stable config exports: a partially synced tree
 * can never fail a build on a missing symbol here. */
const DICT_TIMEOUT_MS = Number(process.env.SPEAKFLOW_DICT_TIMEOUT_MS ?? 6_000);

const CACHE = path.join(process.cwd(), "data", "dict-cache.json");

type Sense = { pos: string; def: string; ex?: string };
type Entry = { phonetic?: string; senses: Sense[] };
/** One upstream's verdict: an entry, or why it couldn't produce one. */
type Src = { entry: Entry | null; reason: string };

export const isWordShape = (w: string) => w.length > 0 && w.length <= 40 && /^[\p{L}'-]+$/u.test(w);

export function formatMean(e: Entry): string {
  return `${e.phonetic ? e.phonetic + " " : ""}${e.senses
    .map((s) => `${s.pos ? `(${s.pos}) ` : ""}${s.def}${s.ex ? ` · e.g. “${s.ex}”` : ""}`)
    .join(" ")}`;
}

const abortReason = (signal: AbortSignal): string =>
  signal.aborted ? (signal.reason === "timeout" ? "timeout" : "cancelled") : "unreachable";

/** Gemini Flash-Lite (existing key) → strict-JSON one-sense entry. */
async function geminiSource(w: string, signal: AbortSignal): Promise<Src> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { entry: null, reason: "no GEMINI_API_KEY" };
  try {
    const res = await fetch(GENERATE_CONTENT_URL(FALLBACK_MODEL), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Concise English-learner dictionary entry for the word "${w}": one part of speech, one clear definition, one short natural example sentence. JSON only.`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "object",
            properties: { pos: { type: "string" }, def: { type: "string" }, ex: { type: "string" } },
            required: ["pos", "def", "ex"],
          },
        },
      }),
      signal,
    });
    if (!res.ok) return { entry: null, reason: `http ${res.status}` };
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts ?? [])
      .map((x: { text?: string }) => x.text ?? "")
      .join("");
    const j = JSON.parse(text) as { pos?: string; def?: string; ex?: string };
    return j.def
      ? { entry: { senses: [{ pos: j.pos ?? "", def: j.def, ex: j.ex }] }, reason: "" }
      : { entry: null, reason: "no entry" };
  } catch {
    return { entry: null, reason: abortReason(signal) };
  }
}

/** Free keyless Dictionary API → up to two senses (first definition + example). */
async function freeSource(w: string, signal: AbortSignal): Promise<Src> {
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`, {
      signal,
    });
    if (!res.ok) return { entry: null, reason: `http ${res.status}` };
    const data = (await res.json()) as {
      phonetic?: string;
      phonetics?: { text?: string }[];
      meanings?: { partOfSpeech: string; definitions: { definition: string; example?: string }[] }[];
    }[];
    const entry: Entry = {
      phonetic: data[0]?.phonetic ?? data[0]?.phonetics?.find((p) => p.text)?.text,
      senses: (data[0]?.meanings ?? []).slice(0, 2).map((m) => ({
        pos: m.partOfSpeech,
        def: m.definitions[0]?.definition ?? "",
        ex: m.definitions[0]?.example,
      })),
    };
    return entry.senses.length ? { entry, reason: "" } : { entry: null, reason: "no entry" };
  } catch {
    return { entry: null, reason: abortReason(signal) };
  }
}

async function readCache(): Promise<Record<string, Entry>> {
  try {
    return JSON.parse(await fs.readFile(CACHE, "utf8"));
  } catch {
    return {};
  }
}

async function writeCache(cache: Record<string, Entry>): Promise<void> {
  await fs.mkdir(path.dirname(CACHE), { recursive: true });
  await fs.writeFile(CACHE, JSON.stringify(cache)).catch(() => {});
}

/**
 * Cache hit → pure file read. Miss → race both upstreams in parallel (each
 * capped by DICT_TIMEOUT_MS; the winner aborts the loser so its stall can't
 * delay the answer). Never throws: a total miss returns a null entry plus a
 * human-readable reason for the UI.
 */
export async function lookup(word: string): Promise<{ entry: Entry | null; reason: string }> {
  const w = word.trim().toLowerCase();
  if (!isWordShape(w)) return { entry: null, reason: "bad word shape" };
  const cache = await readCache();
  if (cache[w]) return { entry: cache[w], reason: "" };

  const cg = new AbortController();
  const cf = new AbortController();
  const tg = setTimeout(() => cg.abort("timeout"), DICT_TIMEOUT_MS);
  const tf = setTimeout(() => cf.abort("timeout"), DICT_TIMEOUT_MS);
  const gP = geminiSource(w, cg.signal).then((r) => {
    if (r.entry) cf.abort("won");
    return r;
  });
  const fP = freeSource(w, cf.signal).then((r) => {
    if (r.entry) cg.abort("won");
    return r;
  });
  const [g, f] = await Promise.all([gP, fP]);
  clearTimeout(tg);
  clearTimeout(tf);

  const entry = g.entry ?? f.entry;
  if (entry) {
    cache[w] = entry;
    await writeCache(cache);
    return { entry, reason: "" };
  }
  return { entry: null, reason: `gemini: ${g.reason || "fail"} · free: ${f.reason || "fail"}` };
}
