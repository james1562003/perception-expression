
"use client";

import { useEffect, useState } from "react";
import { useStore, detectPlatform, type Platform } from "@/lib/store";
import { useStandalone } from "@/lib/viewport"; // v5.0.2 · Job 3 — reactive display-mode (was computed once at mount)

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li>
      <b style={{ marginRight: 6 }}>{n}.</b>
      {children}
    </li>
  );
}

export default function InstallCard() {
  const { store, set, canInstall, install } = useStore();
  const [platform, setPlatform] = useState<Platform>("other");
  // v5.0.2 · Job 3 — REACTIVE: the card re-evaluates when the app enters an
  // installed display-mode (matchMedia change), not once at mount.
  const standalone = useStandalone();

  useEffect(() => {
    setPlatform(detectPlatform());
  }, []);

  if (store.installDismissed || standalone) return null;

  return (
    <div className="card">
      <div className="card-title">
        <span>Install on your phone</span>
        <button
          onClick={() => set({ installDismissed: true })}
          style={{ fontSize: 16, lineHeight: 1, fontWeight: 400 }}
          aria-label="Dismiss install instructions"
        >
          ×
        </button>
      </div>
      <div className="card-pad">
        {platform === "ios" ? (
          <>
            <p className="small" style={{ margin: "0 0 8px", fontWeight: 700 }}>
              iPhone / iPad — use Safari
            </p>
            <ol className="install-steps">
              <Step n={1}>Open this page in <b>Safari</b> (not Chrome) — in iOS, only Safari can install web apps.</Step>
              <Step n={2}>Tap the <b>Share</b> button <span className="glyph">↑</span> (square with arrow, bottom of Safari).</Step>
              <Step n={3}>Scroll down and tap <b>Add to Home Screen</b>.</Step>
              <Step n={4}>Tap <b>Add</b> — the black “V” icon appears on your home screen; it opens like a game — full screen, no browser bars — and works offline.</Step>
            </ol>
          </>
        ) : (
          <>
            <p className="small" style={{ margin: "0 0 8px", fontWeight: 700 }}>
              Android — Chrome
            </p>
            {canInstall ? (
              <button className="btn solid" onClick={() => install()}>
                Install app now
              </button>
            ) : (
              <ol className="install-steps">
                <Step n={1}>Open this page in <b>Chrome</b>.</Step>
                <Step n={2}>Tap the <b>⋮ menu</b> (top right).</Step>
                <Step n={3}>Tap <b>Add to Home screen</b> or <b>Install app</b>.</Step>
                <Step n={4}>Confirm — the black “V” icon appears on your home screen; it opens like a game — full screen, no browser bars — and works offline.</Step>
              </ol>
            )}
          </>
        )}
      </div>
    </div>
  );
}





