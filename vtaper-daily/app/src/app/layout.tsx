
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "V-Taper Daily",
  description:
    "Multi-year adaptive V-taper planner — one training plan that scales to any body, nutrition that auto-adapts to you, daily checklist and weekly log",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "V-Taper Daily",
    /* v5.0.2 · Job 3 — black-translucent: the app draws edge-to-edge UNDER the
       status bar (with viewport-fit=cover already emitted); the topbar's
       --safe-top padding = max(env(safe-area-inset-top), 32px) keeps all text
       below the bar while the background paints through it — the native app
       feel the manifest promises. "default" drew a solid black bar ABOVE the
       app (the "webpage" feel). */
    statusBarStyle: "black-translucent",
  },
  /* v5.0.2 · Job 3 — Next 16 emits ONLY mobile-web-app-capable from
     appleWebApp.capable (verified in metadata-elements.js); the
     apple-prefixed form is the classic WebKit signal for Add to Home Screen
     standalone. Emitting BOTH means every WebKit generation honors the
     install (instrumented: the v5.0.1 built head carried NO apple-prefixed
     capable meta — count 0). */
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};

const STARTUP_IMAGES = [
  [430, 932, 3], [440, 956, 3], [428, 926, 3], [430, 926, 3], [414, 896, 3],
  [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3],
  [1024, 1366, 2], [834, 1194, 2], [820, 1180, 2], [744, 1133, 2],
] as const;

/* v4.8.1 · Job 1.5 — pre-paint theme boot. The static HTML ships
   data-theme="light"; React sets the real theme in an effect AFTER mount,
   which flashes white for a dark-preference boot. This blocking script runs
   before first paint, reads the same localStorage key the store hydrates
   from, and flips the attribute early. Pure read — it never writes storage. */
const THEME_BOOT = `(function(){try{var s=localStorage.getItem("vtaper_v3");if(!s)return;var d=JSON.parse(s).dark;if(d===true)document.documentElement.dataset.theme="dark";}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    /* suppressHydrationWarning (v5.0.2 · Job 1): the pre-paint THEME_BOOT
       script intentionally flips data-theme BEFORE React hydrates, so the
       server's data-theme="light" legitimately mismatches the DOM for dark
       users. Without the flag React logs a hydration error on EVERY page
       load (instrumented: d1-dev-console-report.json) — with it, this
       element is the documented next-themes pattern: server-rendered
       "light", client owns the attribute thereafter. */
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        {STARTUP_IMAGES.map(([w, h, dpr]) => (
          <link
            key={`${w}x${h}`}
            rel="apple-touch-startup-image"
            media={`screen and (device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`}
            href={`/icons/splash-${w * dpr}x${h * dpr}.png`}
          />
        ))}
        {children}
      </body>
    </html>
  );
}





