import Papa from "papaparse";
import type { LeadInput } from "./types";
import { isLinkedinProfileUrl } from "./normalize";

/**
 * CSV import compatible with the AXXESS lead template
 * (`gtm/leads_template.csv`: company,contact_name,email,phone,country,consent_basis,source)
 * plus optional research columns: role, segment, company_size, domain, linkedin_url.
 */

export const TEMPLATE_COLUMNS = [
  "company",
  "contact_name",
  "email",
  "phone",
  "country",
  "consent_basis",
  "source",
] as const;
export const OPTIONAL_COLUMNS = ["role", "segment", "company_size", "domain", "linkedin_url"] as const;
export const REQUIRED_COLUMNS = ["company", "contact_name", "country"] as const;

const ALIASES: Record<string, string> = {
  title: "role",
  job_title: "role",
  linkedin: "linkedin_url",
  linkedin_profile: "linkedin_url",
  profile_url: "linkedin_url",
  employees: "company_size",
  size: "company_size",
  name: "contact_name",
};

export const COUNTRIES = ["IN", "AE"] as const;
export const CONSENT_BASES = ["opt_in", "b2b_legitimate_interest"] as const;

export interface RowError {
  /** 1-based line number in the file, counting the header as line 1. */
  line: number;
  errors: string[];
  raw: Record<string, string>;
}

export interface ParseResult {
  rows: { line: number; lead: LeadInput }[];
  rowErrors: RowError[];
  /** Problems with the file itself (missing columns, unreadable CSV). */
  fileErrors: string[];
}

function normHeader(h: string): string {
  const k = h.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return ALIASES[k] ?? k;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;

export function validateRow(raw: Record<string, string>): { lead: LeadInput | null; errors: string[] } {
  const get = (k: string) => (raw[k] ?? "").trim();
  const errors: string[] = [];

  const company = get("company");
  const contactName = get("contact_name");
  const email = get("email");
  const phone = get("phone");
  const country = get("country").toUpperCase();
  const consentBasis = get("consent_basis");
  const linkedinUrl = get("linkedin_url");
  const sizeRaw = get("company_size").replace(/[, ]/g, "");

  if (!company) errors.push("company is required");
  if (!contactName) errors.push("contact_name is required: Linksmarty drafts notes to a named person");
  if (!country) errors.push("country is required");
  else if (!(COUNTRIES as readonly string[]).includes(country)) errors.push(`country must be IN or AE, got "${country}"`);
  if (email && !EMAIL_RE.test(email)) errors.push(`email "${email}" is not a valid address`);
  if (phone && !PHONE_RE.test(phone)) errors.push(`phone "${phone}" is not a valid number`);
  if (consentBasis && !(CONSENT_BASES as readonly string[]).includes(consentBasis)) {
    errors.push(`consent_basis must be opt_in or b2b_legitimate_interest, got "${consentBasis}"`);
  }
  if (linkedinUrl && !isLinkedinProfileUrl(linkedinUrl)) {
    errors.push(`linkedin_url must be a profile link like https://www.linkedin.com/in/name, got "${linkedinUrl}"`);
  }
  let companySize: number | null = null;
  if (sizeRaw) {
    // Accept "50" or a range like "11-50" (uses the upper bound).
    const m = sizeRaw.match(/^(\d+)(?:-(\d+))?\+?$/);
    if (!m) errors.push(`company_size must be a number or a range like 11-50, got "${get("company_size")}"`);
    else companySize = Number(m[2] ?? m[1]);
  }

  if (errors.length) return { lead: null, errors };
  return {
    lead: {
      company,
      contactName,
      email,
      phone,
      country,
      consentBasis,
      source: get("source"),
      role: get("role"),
      segment: get("segment"),
      companySize,
      domain: get("domain"),
      linkedinUrl,
    },
    errors,
  };
}

export function parseLeadsCsv(text: string): ParseResult {
  const result: ParseResult = { rows: [], rowErrors: [], fileErrors: [] };
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: normHeader,
  });
  const headers = parsed.meta.fields ?? [];
  const missing = REQUIRED_COLUMNS.filter((c) => !headers.includes(c));
  if (missing.length) {
    result.fileErrors.push(
      `Missing required column(s): ${missing.join(", ")}. Expected the AXXESS template header: ${TEMPLATE_COLUMNS.join(",")}`,
    );
    return result;
  }
  for (const err of parsed.errors) {
    if (err.type === "Quotes") result.fileErrors.push(`Line ${(err.row ?? 0) + 2}: ${err.message}`);
  }

  parsed.data.forEach((raw, i) => {
    const line = i + 2;
    const { lead, errors } = validateRow(raw);
    if (lead) result.rows.push({ line, lead });
    else result.rowErrors.push({ line, errors, raw });
  });
  return result;
}
