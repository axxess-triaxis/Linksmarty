import { describe, expect, it } from "vitest";
import { findPublicSecrets } from "@/lib/suite-kit/envGuard";

// The suite kit's build-time guard (src/lib/suite-kit/envGuard.ts, used in next.config.ts).
// Values are built at runtime so no secret-shaped literal sits in the repo for scanners to flag.
const fake = (prefix: string) => prefix + "x".repeat(36);
const pem = (kind: string) => `-----BEGIN ${kind}PRIVATE KEY-----\nabc\n-----END ${kind}PRIVATE KEY-----`;

describe("findPublicSecrets", () => {
  it("flags a Firebase service-account key pasted into a NEXT_PUBLIC_ var, without echoing it", () => {
    const problems = findPublicSecrets({ NEXT_PUBLIC_FIREBASE_PRIVATE_KEY: pem("") });
    expect(problems).toEqual(["NEXT_PUBLIC_FIREBASE_PRIVATE_KEY looks like a private key"]);
    expect(problems.join()).not.toContain("abc");
  });

  it("flags other secret shapes", () => {
    const problems = findPublicSecrets({
      NEXT_PUBLIC_A: fake("ghp_"),
      NEXT_PUBLIC_B: fake("sb_secret_"),
      NEXT_PUBLIC_C: pem("RSA "),
    });
    expect(problems).toHaveLength(3);
    expect(problems.join()).not.toContain("xxxx");
  });

  it("ignores server-only vars, even when they hold the real key", () => {
    expect(
      findPublicSecrets({
        FIREBASE_PRIVATE_KEY: pem(""),
        LINKSMARTY_BASIC_AUTH_PASSWORD: fake("ghp_"),
        NEXT_PUBLIC_SITE_NAME: "Linksmarty",
      }),
    ).toEqual([]);
  });
});
