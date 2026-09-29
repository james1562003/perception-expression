/**
 * Post-chat coaching readout (opt-in: D key on break screens, D-T5).
 * Flash-Lite over the chat's journal transcript → ≤3 bullets + ≤3 weakness tags
 * from a fixed vocabulary (so pack tags can match them in the draw).
 * Same strict-JSON machinery as fallback.ts; reads only what the journal holds.
 */
import { promises as fs } from "fs";
import { FALLBACK_MODEL, FALLBACK_TIMEOUT_MS, GENERATE_CONTENT_URL } from "@/lib/shared/config";
import type { TurnRecord } from "@/lib/shared/types";
import { journalFileFor } from "./journal";

interface Debrief {
  bullets: string[];
  tags: string[];
}

const DEBRIEF_SCHEMA = {
  type: "object",
  properties: {
    bullets: { type: "array", items: { type: "string" } },
    tags: { type: "array", items: { type: "string" } },
  },
  required: ["bullets", "tags"],
} as const;

const TAG_VOCAB =
  "hedging, framing, exit, composure, de-escalation, pushback, small-talk, resolution, grammar, fluency, vocabulary";

export async function generateDebrief(sessionId: string): Promise<Debrief | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  let transcript: string;
  try {
    const lines = (await fs.readFile(journalFileFor(sessionId, "turns"), "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as TurnRecord);
    transcript = lines
      .filter((r) => r.role === "user" || r.role === "assistant")
      .slice(-40)
      .map((r) => `${r.role === "user" ? "Learner" : "Coach"}: ${String(r.text).slice(0, 400)}`)
      .join("\n")
      .slice(0, 12_000);
  } catch {
    return null; // no journal for this session
  }
  if (!transcript) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FALLBACK_TIMEOUT_MS);
  try {
    const res = await fetch(GENERATE_CONTENT_URL(FALLBACK_MODEL), {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `You coach an English learner right after one spoken practice chat. Transcript:
${transcript}

Return JSON only. "bullets": at most 3 short, kind, specific coaching points about HOW the learner spoke (phrasing, grammar patterns, hesitation, framing — one clause each, max 12 words). "tags": at most 3 weakness labels, lowercase, chosen only from: ${TAG_VOCAB}.`,
              },
            ],
          },
        ],
        generationConfig: { responseMimeType: "application/json", responseSchema: DEBRIEF_SCHEMA, temperature: 0.4 },
      }),
    });
    if (!res.ok) {
      console.error("[debrief] generateContent HTTP", res.status);
      return null;
    }
    const data = await res.json();
    const text: string | undefined = data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "")
      .join("");
    if (!text) return null;
    const j = JSON.parse(text) as { bullets?: unknown; tags?: unknown };
    const vocab = TAG_VOCAB.split(", ");
    const bullets = Array.isArray(j.bullets)
      ? j.bullets.filter((x): x is string => typeof x === "string").slice(0, 3).map((x) => x.slice(0, 120))
      : [];
    const tags = Array.isArray(j.tags)
      ? j.tags.filter((x): x is string => typeof x === "string" && vocab.includes(x)).slice(0, 3)
      : [];
    return bullets.length ? { bullets, tags } : null;
  } catch (err) {
    console.error("[debrief] failed:", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
