import type { NextConfig } from "next";
import { findPublicSecrets } from "./src/lib/suite-kit/envGuard";

// The suite kit's guard (plan step 19): NEXT_PUBLIC_* values are inlined into the browser bundle,
// so refuse to build if one holds a secret (say FIREBASE_PRIVATE_KEY pasted under the wrong name).
const leaks = findPublicSecrets(process.env);
if (leaks.length > 0) {
  // Values are never printed, only which variable is wrong and why.
  throw new Error(`Refusing to build: public env vars contain secrets:\n- ${leaks.join("\n- ")}`);
}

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
