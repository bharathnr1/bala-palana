import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // A dynamic page revisited within 30s (back/forward, tab switches) reuses
    // the client router cache instead of re-rendering on the server. Server
    // Actions still purge it through revalidatePath/updateTag.
    staleTimes: { dynamic: 30 },
  },
  // Tailwind is compiled by its Turbopack loader; there is no PostCSS step.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
