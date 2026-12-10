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

  it("flags tokens pasted with a prefix such as Bearer, token= or KEY_", () => {
    expect(
      findPublicSecrets({
        NEXT_PUBLIC_A: `Bearer ${fake("ghp_")}`,
        NEXT_PUBLIC_B: `token=${fake("sbp_")}`,
        NEXT_PUBLIC_C: `KEY_${fake("ghp_")}`,
      }),
    ).toEqual([
      "NEXT_PUBLIC_A looks like a GitHub token",
      "NEXT_PUBLIC_B looks like a Supabase personal access token",
      "NEXT_PUBLIC_C looks like a GitHub token",
    ]);
  });

  it("decodes a JWT payload, so a service_role key is caught whatever its field order", () => {
    const b64url = (s: string) => Buffer.from(s).toString("base64url");
    const jwt = (payload: object) =>
      [b64url('{"alg":"HS256","typ":"JWT"}'), b64url(JSON.stringify(payload)), "x".repeat(43)].join(".");
    expect(
      findPublicSecrets({
        NEXT_PUBLIC_A: jwt({ role: "service_role", iss: "supabase" }),
        NEXT_PUBLIC_B: `KEY_${jwt({ role: "service_role" })}`,
        NEXT_PUBLIC_ANON: jwt({ role: "anon", iss: "supabase" }),
        NEXT_PUBLIC_BAD: `${b64url('{"alg":"HS256"}')}.!!!.sig`,
      }),
    ).toEqual([
      "NEXT_PUBLIC_A looks like a Supabase service_role JWT",
      "NEXT_PUBLIC_B looks like a Supabase service_role JWT",
    ]);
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
