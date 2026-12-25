
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export", // fully static app: no API routes, no SSR — deployable as pure static files
  allowedDevOrigins: [
    "http://localhost:3000",
    // v5.0.2 · Job 1 — accessing the dev server via the loopback IP is a
    // legitimate local origin; without it Next blocks /_next/hmr
    // (instrumented: 11 console WebSocket errors, dead HMR).
    "http://127.0.0.1:3000",
  ],
};

export default nextConfig;





