/**
 * Normalisation shared by exclusion matching in TypeScript and the keys the
 * SQL stores keep, so every layer compares the same strings.
 */

const COMPANY_SUFFIXES = [
  "private limited",
  "pvt ltd",
  "pvt. ltd.",
  "pvt",
  "limited",
  "ltd",
  "llc",
  "l.l.c",
  "l l c",
  "fz llc",
  "fze",
  "fzco",
  "fz",
  "dmcc",
  "inc",
  "llp",
];

function collapse(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // drop Latin accents only
    .normalize("NFC")
    .toLowerCase()
    .replace(/&/g, " and ")
    // Keep letters, marks and digits in every script (Arabic, Devanagari, ...).
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** "Example Pvt. Ltd." and "example" give the same key. */
export function companyKey(name: string): string {
  let key = collapse(name);
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of COMPANY_SUFFIXES) {
      const s = collapse(suffix);
      if (key.endsWith(" " + s)) {
        key = key.slice(0, -s.length - 1).trim();
        changed = true;
      }
    }
  }
  return key;
}

export function nameKey(name: string): string {
  return collapse(name);
}

export function emailKey(email: string): string {
  return email.trim().toLowerCase();
}

/** Accepts "https://www.Example.ae/x", "example.ae" or "@example.ae". */
export function domainKey(input: string): string {
  let d = input.trim().toLowerCase();
  if (!d) return "";
  d = d.replace(/^[a-z]+:\/\//, "").replace(/^@/, "");
  d = d.split(/[/?#]/)[0];
  d = d.replace(/:\d+$/, "").replace(/^www\./, "").replace(/\.$/, "");
  return d;
}

export function domainFromEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return at === -1 ? "" : domainKey(email.slice(at + 1));
}

/** https://www.linkedin.com/in/Asha-Rao/?x=1 -> linkedin.com/in/asha-rao */
export function linkedinKey(url: string): string {
  const m = url
    .trim()
    .toLowerCase()
    .match(/^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([^/?#]+)/);
  if (!m) return "";
  let slug = m[1];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    // Malformed percent-encoding: keep the raw slug rather than abort the import.
  }
  return `linkedin.com/in/${slug}`;
}

export function isLinkedinProfileUrl(url: string): boolean {
  return /^https:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^/?#\s]+\/?(?:[?#].*)?$/i.test(url.trim());
}
