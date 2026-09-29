/**
 * Last-resort chips — guarantees the "exactly 3" invariant if both the model
 * tool call AND the server fallback fail.
 */
import type { Suggestion } from "./types";

export function cannedSet(): Suggestion[] {
  return [
    { text: "That's interesting — tell me more.", kind: "reply" },
    { text: "Why do you think that is?", kind: "question" },
    { text: "Honestly, I couldn't agree more.", kind: "upgrade" },
  ];
}
