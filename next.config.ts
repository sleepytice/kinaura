import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // postgres.js and the Anthropic SDK run on the Node.js server only.
  serverExternalPackages: ["postgres"],
};

export default nextConfig;
