import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Linksmarty is a local, single-founder tool; see README before hosting it.
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // The import action accepts a CSV of up to 2 MB (MAX_BYTES in
      // src/app/actions.ts); leave room for multipart overhead.
      bodySizeLimit: "3mb",
    },
  },
};

export default nextConfig;
