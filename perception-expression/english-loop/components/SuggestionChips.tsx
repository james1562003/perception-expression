"use client";

import type React from "react";
import type { SuggestionSet } from "@/lib/shared/types";

const KIND_LABEL: Record<string, string> = {
  reply: "Reply",
  question: "Ask",
  upgrade: "Level up",
};

export function SuggestionChips({
  set,
  stale,
  disabled,
  onPick,
}: {
  set: SuggestionSet | null;
  stale: boolean;
  disabled: boolean;
  onPick: (text: string) => void;
}) {
  if (!set) {
    return (
      <div style={styles.row}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="sf-chip sf-chip-skeleton">
            &nbsp;
          </div>
        ))}
      </div>
    );
  }
  return (
    <div style={{ ...styles.row, opacity: stale ? 0.4 : 1 }}>
      {set.suggestions.map((s, i) => (
        <button
          key={`${set.source}-${i}-${s.text.slice(0, 8)}`}
          className="sf-chip"
          onClick={() => onPick(s.text)}
          disabled={disabled}
          title={
            `${KIND_LABEL[s.kind] ?? s.kind}${s.cefr ? ` · ${s.cefr}` : ""}` +
            ` · source: ${set.source}${set.ttfrMs != null ? ` · ${set.ttfrMs}ms` : ""}` +
            `\nTap to send as your line — or read it aloud!`
          }
        >
          <span className="sf-chip-badge">{KIND_LABEL[s.kind] ?? s.kind}</span>
          <span style={{ fontWeight: 500 }}>“{s.text}”</span>
        </button>
      ))}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  row: { display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", transition: "opacity .2s" },
};
