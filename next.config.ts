import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Public pages only. Keep the CRM, Studio, file previews and APIs independent.
  async headers() {
    return [{
      source: "/:lang(pt|en|fr)/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Content-Security-Policy", value: "base-uri 'self'; object-src 'none'; frame-ancestors 'self'; script-src 'self' 'unsafe-inline'" },
      ],
    }];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.sanity.io",
      },
    ],
  },
  outputFileTracingIncludes: {
    "/api/generate-itinerary": [
      // PDF.js loads these at runtime, outside the static import graph.
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "./node_modules/@docx-editor.dev/fonts-cjk/assets/*.otf",
      "./node_modules/pdfkit/js/data/**/*",
      "./public/itinerary-covers/**/*",
      "./node_modules/@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff",
      "./node_modules/@fontsource/dm-sans/files/dm-sans-latin-700-normal.woff",
      "./node_modules/@fontsource/lora/files/lora-latin-600-normal.woff",
      "./src/data/itinerary-geonames-cities.tsv.gz",
      "./node_modules/@napi-rs/canvas/**/*",
      "./node_modules/@napi-rs/canvas-*/**/*",
    ],
  },
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "pdfkit"],
};

export default nextConfig;
