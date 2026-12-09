import type { LeadInput } from "./types";
import { inferSegment } from "./icp";

/**
 * Drafts a LinkedIn connection note. v1 uses fixed templates; an LLM drafter
 * can implement the same interface later. It should start from the AXXESS Suite
 * kit's model defaults (Groq free tier first): add "models.ts" to FILES in
 * scripts/sync-suite-kit.mjs and import from src/lib/suite-kit/models.ts.
 * Notes are only ever drafts: the founder edits, copies and sends each one by hand.
 */
export interface NoteDrafter {
  draft(lead: LeadInput): string;
}

/** LinkedIn's limit for a connection note. Free accounts may get 200. */
export const NOTE_MAX = 300;
export const NOTE_FREE_ACCOUNT_MAX = 200;

const COUNTRY_NAMES: Record<string, string> = { IN: "India", AE: "the UAE" };

export const TEMPLATES = {
  brokerage:
    "Hi {first}, I'm building AXXESS at Triaxis: one workspace for tasks, documents, a CRM and an AI assistant, made for small real estate teams in {country}. I'd value your view on how {company} runs deals. Happy to connect.",
  clinic:
    "Hi {first}, I'm building AXXESS at Triaxis: one workspace for tasks, documents, a CRM and an AI assistant, made for private clinics in {country}. I'd value your view on how {company} runs its front office. Happy to connect.",
  other:
    "Hi {first}, I'm building AXXESS at Triaxis, an AI workspace for small organisations in {country}. I'd value your view on how {company} works day to day. Happy to connect.",
} as const;

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}

export class TemplateDrafter implements NoteDrafter {
  constructor(private readonly templates: Record<keyof typeof TEMPLATES, string> = TEMPLATES) {}

  draft(lead: LeadInput): string {
    const { segment } = inferSegment(lead.segment, lead.company);
    const first = lead.contactName.trim().split(/\s+/)[0] || "there";
    const vars = {
      first,
      company: lead.company.trim(),
      country: COUNTRY_NAMES[lead.country.toUpperCase()] ?? lead.country,
    };
    let note = fill(this.templates[segment], vars);
    if (note.length > NOTE_MAX) {
      // Long company names: drop the company sentence rather than cut mid-word.
      note = fill(this.templates[segment], { ...vars, company: "your team" });
    }
    return note.slice(0, NOTE_MAX);
  }
}

export const defaultDrafter: NoteDrafter = new TemplateDrafter();
