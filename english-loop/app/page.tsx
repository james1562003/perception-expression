import Link from "next/link";
import { KeyHelp } from "@/components/KeyHelp";

/**
 * Menu — three bare tiles + the tagline. No per-tile definitions (a daily
 * user knows the modes) and no per-request data: today's DRILL prescription
 * — loops × slice, N, measured audio — lives on the /drill startup screen,
 * so this page renders fully static.
 */
export default function Menu() {
  const MODES = [
    { href: "/read", label: "READ" },
    { href: "/drill", label: "DRILL" },
    { href: "/talk", label: "TALK" },
  ];
  return (
    // Optical center sits low on tall screens — nudge the block up a touch.
    <main className="screen" style={{ paddingBottom: "10vh" }}>
      <h1 style={{ fontSize: 40, letterSpacing: 6, margin: 0 }}>LOOP</h1>
      <p style={{ color: "#969696", fontSize: 13, marginTop: 6 }}>read · drill · talk — the English loop</p>
      <nav style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 32, width: "min(420px, 90vw)" }}>
        {MODES.map((m) => (
          <Link key={m.href} href={m.href} className="sf-btn sf-btn-outline sf-tile">
            <span style={{ fontSize: 22, fontWeight: 700, letterSpacing: 3 }}>{m.label}</span>
          </Link>
        ))}
      </nav>
      <KeyHelp screen="menu" />
    </main>
  );
}
