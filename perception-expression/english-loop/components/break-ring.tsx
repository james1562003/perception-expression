import { mmss } from "@/lib/shared/time";

/** Break countdown ring (shared by drill and read): depleting circle + MM:SS. */
export function BreakRing({ remaining, total, fontSize }: { remaining: number; total: number; fontSize: number }) {
  const f = Math.max(0, Math.min(1, remaining / total));
  const r = Math.min(window.innerWidth, window.innerHeight) / 2 - 40;
  const thickness = Math.max(3, Math.floor(r / 40));
  const c = 2 * Math.PI * r;
  return (
    <>
      <svg width={2 * r + thickness} height={2 * r + thickness} style={{ position: "absolute" }}>
        <circle
          cx={r + thickness / 2}
          cy={r + thickness / 2}
          r={r}
          fill="none"
          stroke="#ffffff"
          strokeWidth={thickness}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - f)}
          transform={`rotate(-90 ${r + thickness / 2} ${r + thickness / 2})`}
        />
      </svg>
      <div style={{ position: "relative", fontSize, color: "#fff" }}>{mmss(remaining)}</div>
    </>
  );
}
