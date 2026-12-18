import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  outputFileTracingRoot: path.resolve(__dirname),
  // Single-threaded @ffmpeg/core works without SharedArrayBuffer/COEP require-corp,
  // avoiding ERR_BLOCKED_BY_RESPONSE.NotSameOriginAfterDefaultedToSameOriginByCoep on Vercel Blob media.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
        ],
      },
    ];
  },
  // 2. Optimization for heavy libraries
  serverExternalPackages: ["@ffmpeg/ffmpeg"],
};

export default nextConfig;