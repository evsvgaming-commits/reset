import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page here is per-user and request-time, so Cache Components is off.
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
