/**
 * Server-only prompt assets (fallback generator). Shared assets live in
 * lib/shared/prompts.ts so the client bundle never imports server modules.
 */
import type { CefrLevel } from "@/lib/shared/types";

/** Prompt for the server-side fallback generator (strict JSON via responseSchema). */
export function buildFallbackPrompt(input: {
  level: CefrLevel;
  userTurn: string;
  assistantTurn: string;
  topicTag?: string;
}): string {
  const nextLevel: CefrLevel = input.level === "A2" ? "B1" : input.level === "B1" ? "B2" : "C1";
  return `You generate the 3 on-screen suggestions for an English conversation practice app.
Learner level: CEFR ${input.level}. Conversation so far:
Learner: "${input.userTurn}"
Coach (speaking now): "${input.assistantTurn}"

Return JSON only, matching the schema. Exactly 3 suggestions:
1. kind "reply"  — a natural direct answer the learner could say next (max 10 words, level ${input.level}).
2. kind "question" — a follow-up question the learner could ask (max 12 words).
3. kind "upgrade" — same intent as #1 at level ${nextLevel}, with one natural idiom or phrasal verb (max 14 words).
All: first person, spoken English, pronounceable, distinct, no labels/emojis. topicTag: greeting|story|opinion|default.`;
}

/** Strict JSON schema for the fallback responseSchema (Flash-Lite structured output). */
export const FALLBACK_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          kind: { type: "string", enum: ["reply", "question", "upgrade"] },
          cefr: { type: "string", enum: ["A2", "B1", "B2", "C1"] },
        },
        required: ["text", "kind"],
      },
    },
    topicTag: { type: "string" },
  },
  required: ["suggestions"],
} as const;
