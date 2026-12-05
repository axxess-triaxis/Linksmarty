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

/** Largest CSV accepted, in UTF-8 bytes (the same unit as an uploaded file's size). */
export const MAX_CSV_BYTES = 2_000_000;

export function csvTooLarge(text: string): boolean {
  return new TextEncoder().encode(text).length > MAX_CSV_BYTES;
}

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

interface CsvRecord {
  /** 1-based physical line where the record starts. */
  line: number;
  fields: string[];
}

/**
 * RFC 4180 CSV reader that keeps each record's physical start line, so error
 * reports point at the right line even after blank lines or quoted values
 * that span lines. Returns the line of an unclosed quote, if any.
 */
export function readCsvRecords(text: string): {
  records: CsvRecord[];
  unclosedQuoteLine: number | null;
  strayTextLine?: number;
} {
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteLine = 0;
  let line = 1;
  let recordLine = 1;
  let i = 0;
  const endRecord = () => {
    fields.push(field);
    records.push({ line: recordLine, fields });
    fields = [];
    field = "";
  };
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        const next = text[i + 1];
        if (next !== undefined && next !== "," && next !== "\n" && next !== "\r") {
          return { records, unclosedQuoteLine: null, strayTextLine: line };
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && field.trim() === "") {
      inQuotes = true;
      quoteLine = line;
      field = "";
    } else if (ch === ",") {
      fields.push(field);
      field = "";
    } else if (ch === "\r" && text[i + 1] === "\n") {
      // handled by the \n on the next step
    } else if (ch === "\n" || ch === "\r") {
      endRecord();
      line++;
      recordLine = line;
    } else {
      field += ch;
    }
    i++;
  }
  if (inQuotes) return { records, unclosedQuoteLine: quoteLine };
  if (field !== "" || fields.length) endRecord();
  return { records, unclosedQuoteLine: null };
}

const isBlank = (fields: string[]) => fields.every((f) => f.trim() === "");

export function parseLeadsCsv(text: string): ParseResult {
  const result: ParseResult = { rows: [], rowErrors: [], fileErrors: [] };
  const { records, unclosedQuoteLine, strayTextLine } = readCsvRecords(text.replace(/^﻿/, ""));
  if (unclosedQuoteLine !== null) {
    // A stray quote swallows the rest of the file, so no row can be trusted.
    result.fileErrors.push(
      `Line ${unclosedQuoteLine}: a quoted value is never closed. Nothing was imported; fix the quote and import again.`,
    );
    return result;
  }
  if (strayTextLine !== undefined) {
    result.fileErrors.push(
      `Line ${strayTextLine}: unexpected text after a closing quote. Nothing was imported; put the whole value inside the quotes.`,
    );
    return result;
  }
  const nonBlank = records.filter((r) => !isBlank(r.fields));
  const header = nonBlank.shift();
  const rawHeaders = (header?.fields ?? []).map((h) => h.trim());
  const headers = rawHeaders.map(normHeader);
  // Aliases (e.g. name -> contact_name) must not let one column silently replace another.
  // One pass with a map of first positions, so a very wide header row stays linear.
  const firstIndex = new Map<string, number>();
  for (let b = 0; b < headers.length; b++) {
    if (!headers[b]) continue;
    const a = firstIndex.get(headers[b]);
    if (a !== undefined) {
      result.fileErrors.push(
        `Columns "${rawHeaders[a]}" and "${rawHeaders[b]}" both mean ${headers[b]}. Keep one of them and import again.`,
      );
      return result;
    }
    firstIndex.set(headers[b], b);
  }
  const missing = REQUIRED_COLUMNS.filter((c) => !headers.includes(c));
  if (missing.length) {
    result.fileErrors.push(
      `Missing required column(s): ${missing.join(", ")}. Expected the AXXESS template header: ${TEMPLATE_COLUMNS.join(",")}`,
    );
    return result;
  }

  for (const rec of nonBlank) {
    const raw: Record<string, string> = {};
    headers.forEach((h, idx) => (raw[h] = rec.fields[idx] ?? ""));
    if (rec.fields.length !== headers.length) {
      result.rowErrors.push({
        line: rec.line,
        errors: [`has ${rec.fields.length} columns but the header has ${headers.length}; quote values that contain commas`],
        raw,
      });
      continue;
    }
    const { lead, errors } = validateRow(raw);
    if (lead) result.rows.push({ line: rec.line, lead });
    else result.rowErrors.push({ line: rec.line, errors, raw });
  }
  return result;
}
