"use client";

import { useEffect, useRef } from "react";

export interface TranscriptLine {
  role: "user" | "assistant" | "system";
  text: string;
  final: boolean;
}

export function TranscriptPanel({ lines }: { lines: TranscriptLine[] }) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [lines]);

  return (
    <div
      style={{
        flex: 1,
        overflowY: "auto",
        padding: "8px 4px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maskImage: "linear-gradient(to bottom, transparent, black 12px)",
      }}
    >
      {lines.length === 0 && (
        <div style={{ color: "#666666", fontSize: 14, textAlign: "center", marginTop: 24 }}>
          Transcripts appear here as you speak…
        </div>
      )}
      {lines.map((l, i) => (
        <div
          key={i}
          className={[
            "sf-bubble",
            l.role === "user" ? "sf-bubble-user" : l.role === "assistant" ? "sf-bubble-assistant" : "sf-bubble-system",
            l.final ? "" : "sf-bubble-interim",
          ].join(" ")}
        >
          {l.text}
        </div>
      ))}
      <div ref={endRef} />
    </div>
  );
}
