import { describe, expect, it } from "vitest";
import { checkBasicAuth } from "@/lib/basic-auth";

const env = {
  LINKSMARTY_REQUIRE_AUTH: "true",
  LINKSMARTY_BASIC_AUTH_USER: "founder",
  LINKSMARTY_BASIC_AUTH_PASSWORD: "correct horse battery",
};
const basic = (s: string) => `Basic ${btoa(s)}`;

describe("checkBasicAuth", () => {
  it("allows everything when auth is not required (local dev)", () => {
    expect(checkBasicAuth(null, {})).toBe("allow");
  });
  it("refuses to serve when required but not configured, or the password is short", () => {
    expect(checkBasicAuth(null, { LINKSMARTY_REQUIRE_AUTH: "true" })).toBe("misconfigured");
    expect(checkBasicAuth(basic("a:b"), { ...env, LINKSMARTY_BASIC_AUTH_PASSWORD: "short" })).toBe("misconfigured");
  });
  it("challenges missing or wrong credentials and allows the right ones", () => {
    expect(checkBasicAuth(null, env)).toBe("challenge");
    expect(checkBasicAuth("Bearer x", env)).toBe("challenge");
    expect(checkBasicAuth("Basic !!!", env)).toBe("challenge");
    expect(checkBasicAuth(basic("founder:wrong"), env)).toBe("challenge");
    expect(checkBasicAuth(basic("other:correct horse battery"), env)).toBe("challenge");
    expect(checkBasicAuth(basic("founder:correct horse battery"), env)).toBe("allow");
  });
});
