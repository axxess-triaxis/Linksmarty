/**
 * Optional HTTP Basic auth for hosted deploys. Linksmarty has no user
 * accounts in v1; when LINKSMARTY_REQUIRE_AUTH=true (render.yaml sets it),
 * every request needs LINKSMARTY_BASIC_AUTH_USER / LINKSMARTY_BASIC_AUTH_PASSWORD,
 * and if those are missing the app refuses to serve at all.
 */

export type AuthDecision = "allow" | "challenge" | "misconfigured";

function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function checkBasicAuth(
  header: string | null,
  env: { LINKSMARTY_REQUIRE_AUTH?: string; LINKSMARTY_BASIC_AUTH_USER?: string; LINKSMARTY_BASIC_AUTH_PASSWORD?: string },
): AuthDecision {
  if (env.LINKSMARTY_REQUIRE_AUTH !== "true") return "allow";
  const user = env.LINKSMARTY_BASIC_AUTH_USER ?? "";
  const pass = env.LINKSMARTY_BASIC_AUTH_PASSWORD ?? "";
  if (!user || pass.length < 12) return "misconfigured";
  // The scheme name is case-insensitive (RFC 7235).
  const m = header?.match(/^basic\s+(\S+)\s*$/i);
  if (!m) return "challenge";
  let decoded = "";
  try {
    // RFC 7617 with charset="UTF-8": base64 of the UTF-8 bytes.
    const bytes = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return "challenge";
  }
  const i = decoded.indexOf(":");
  if (i === -1) return "challenge";
  // Evaluate both comparisons so timing does not reveal which part was wrong.
  const okUser = safeEqual(decoded.slice(0, i), user);
  const okPass = safeEqual(decoded.slice(i + 1), pass);
  return okUser && okPass ? "allow" : "challenge";
}
