import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Linksmarty is a local, single-founder tool; see README before hosting it.
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // The import action accepts a CSV of up to 2 MB in UTF-8 bytes (MAX_CSV_BYTES in
      // src/lib/csv.ts); leave room for multipart overhead.
      bodySizeLimit: "3mb",
    },
  },
};

export default nextConfig;
