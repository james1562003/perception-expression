import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The floating "N" dev-tools badge conflicts with cursor-hidden fullscreen
  // modes (drill/read); console + inline error lines cover dev diagnostics.
  devIndicators: false,
};

export default nextConfig;
