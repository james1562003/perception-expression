/**
 * Server-side fallback suggestion generator.
 * REST generateContent against Flash-Lite with responseMimeType=application/json
 * + responseSchema → guaranteed-shape output. Zero extra dependencies.
 */
import { FALLBACK_MODEL, FALLBACK_TIMEOUT_MS, GENERATE_CONTENT_URL } from "@/lib/shared/config";
import type { CefrLevel, Suggestion } from "@/lib/shared/types";
import { FALLBACK_RESPONSE_SCHEMA, buildFallbackPrompt } from "./prompts";

function apiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set (server env)");
  return key;
}

interface FallbackInput {
  level: CefrLevel;
  userTurn: string;
  assistantTurn: string;
  topicTag?: string;
}

/** Returns exactly 3 validated suggestions, or null on any failure (client → canned). */
export async function generateFallbackSuggestions(
  input: FallbackInput,
): Promise<{ suggestions: Suggestion[]; topicTag?: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FALLBACK_TIMEOUT_MS);
  try {
    const res = await fetch(GENERATE_CONTENT_URL(FALLBACK_MODEL), {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey() },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: buildFallbackPrompt(input) }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: FALLBACK_RESPONSE_SCHEMA,
          temperature: 0.8,
        },
      }),
    });
    if (!res.ok) {
      console.error("[fallback] generateContent HTTP", res.status, await res.text().catch(() => ""));
      return null;
    }
    const data = await res.json();
    const text: string | undefined = data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "")
      .join("");
    if (!text) return null;
    const parsed = JSON.parse(text) as { suggestions?: Suggestion[]; topicTag?: string };
    if (!Array.isArray(parsed.suggestions) || parsed.suggestions.length !== 3) return null;
    const clean = parsed.suggestions.filter(
      (s) => typeof s?.text === "string" && s.text.trim().length > 0 && s.text.length <= 90,
    );
    if (clean.length !== 3) return null;
    return { suggestions: clean, topicTag: parsed.topicTag };
  } catch (err) {
    console.error("[fallback] failed:", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
