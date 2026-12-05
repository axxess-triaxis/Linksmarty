import type { Exclusion, ExclusionKind, LeadInput } from "./types";
import {
  companyKey,
  domainFromEmail,
  domainKey,
  emailKey,
  linkedinKey,
  nameKey,
} from "./normalize";

/**
 * The key an exclusion is matched on. People can be excluded by name, email
 * or LinkedIn profile URL; the key says which.
 */
export function exclusionKey(kind: ExclusionKind, value: string): string {
  switch (kind) {
    case "company":
      return companyKey(value);
    case "domain":
      return domainKey(value);
    case "person": {
      const li = linkedinKey(value);
      if (li) return li;
      if (value.includes("@")) return emailKey(value);
      return nameKey(value);
    }
  }
}

/** Domains a lead belongs to: the domain column and the email's domain. */
export function leadDomains(lead: Pick<LeadInput, "domain" | "email">): string[] {
  const out = new Set<string>();
  const d = domainKey(lead.domain);
  if (d) out.add(d);
  const e = domainFromEmail(lead.email);
  if (e) out.add(e);
  return [...out];
}

type MatchableLead = Pick<LeadInput, "company" | "contactName" | "email" | "domain" | "linkedinUrl">;

/** Returns a human-readable reason when the lead matches any exclusion, else null. */
export function findExclusion(lead: MatchableLead, exclusions: Exclusion[]): string | null {
  const company = companyKey(lead.company);
  const domains = leadDomains(lead);
  const person = new Set(
    [nameKey(lead.contactName), emailKey(lead.email), linkedinKey(lead.linkedinUrl)].filter(Boolean),
  );

  for (const ex of exclusions) {
    const key = exclusionKey(ex.kind, ex.value);
    if (!key) continue;
    if (ex.kind === "company" && company && company === key) {
      return `Company "${ex.value}" is on the exclusion list`;
    }
    if (ex.kind === "domain" && domains.some((d) => d === key || d.endsWith("." + key))) {
      return `Domain "${ex.value}" is on the exclusion list`;
    }
    if (ex.kind === "person" && person.has(key)) {
      return `Person "${ex.value}" is on the exclusion list`;
    }
  }
  return null;
}
