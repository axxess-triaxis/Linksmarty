import type { LeadInput, ScoreReason, Segment } from "./types";

/**
 * ICP score, 0 to 100, from four explained rules. AXXESS sells to real estate
 * brokerages and private clinics in India and the UAE, so those score highest.
 * Every rule returns a reason, including when it gives zero points.
 */

const BROKERAGE_WORDS = /\b(real ?estate|realty|realtors?|propert(y|ies)|homes|estates?|brokerage|broker)\b/i;
const CLINIC_WORDS =
  /\b(clinics?|polyclinic|medical|medicare|dental|dentist|health|healthcare|hospital|derma\w*|psycholog\w*|physio\w*|diagnostics?|wellness)\b/i;

export function inferSegment(segment: string, company: string): { segment: Segment; inferred: boolean } {
  const s = segment.trim().toLowerCase();
  if (s) {
    if (BROKERAGE_WORDS.test(s)) return { segment: "brokerage", inferred: false };
    if (CLINIC_WORDS.test(s)) return { segment: "clinic", inferred: false };
    return { segment: "other", inferred: false };
  }
  if (BROKERAGE_WORDS.test(company)) return { segment: "brokerage", inferred: true };
  if (CLINIC_WORDS.test(company)) return { segment: "clinic", inferred: true };
  return { segment: "other", inferred: true };
}

function segmentRule(lead: LeadInput): ScoreReason {
  const max = 30;
  const { segment, inferred } = inferSegment(lead.segment, lead.company);
  const how = inferred ? "inferred from the company name" : `from the segment column ("${lead.segment.trim()}")`;
  if (segment === "brokerage") {
    return { rule: "segment", points: 30, max, detail: `Real estate brokerage, ${how}` };
  }
  if (segment === "clinic") {
    return { rule: "segment", points: 30, max, detail: `Private clinic, ${how}` };
  }
  return {
    rule: "segment",
    points: 0,
    max,
    detail: inferred ? "Segment unknown: no segment column and the name gives no clue" : `Not a target segment (${how})`,
  };
}

function countryRule(lead: LeadInput): ScoreReason {
  const max = 20;
  const c = lead.country.trim().toUpperCase();
  if (c === "IN") return { rule: "country", points: 20, max, detail: "India, a target market" };
  if (c === "AE") return { rule: "country", points: 20, max, detail: "UAE, a target market" };
  return { rule: "country", points: 0, max, detail: `${c || "No country"}: outside India and the UAE` };
}

const DECISION_MAKER =
  /\b(founder|co-?founder|owner|ceo|chief executive|managing director|md|director|partner|principal|proprietor|president|chairman)\b/i;
const VICE = /\b(vice[ -]?president|s?e?vp)\b/gi;
const MANAGER = /\b(head|manager|gm|general manager|s?e?vp|vice[ -]?president|lead|administrator|coo|cto|cfo|cmo)\b/i;

function roleRule(lead: LeadInput): ScoreReason {
  const max = 30;
  const role = lead.role.trim();
  if (!role) return { rule: "role", points: 0, max, detail: "Role unknown" };
  // "Vice President" contains "President": test decision-maker words without VP phrases.
  if (DECISION_MAKER.test(role.replace(VICE, " "))) return { rule: "role", points: 30, max, detail: `"${role}" is a decision maker` };
  if (MANAGER.test(role)) return { rule: "role", points: 15, max, detail: `"${role}" is a manager, likely an influencer` };
  return { rule: "role", points: 5, max, detail: `"${role}" is not a buying role` };
}

function sizeRule(lead: LeadInput): ScoreReason {
  const max = 20;
  const n = lead.companySize;
  if (n === null) return { rule: "company_size", points: 0, max, detail: "Company size unknown" };
  if (n >= 10 && n <= 200) return { rule: "company_size", points: 20, max, detail: `${n} people: small organisation, the AXXESS sweet spot` };
  if (n < 10) return { rule: "company_size", points: 10, max, detail: `${n} people: very small, may not need a shared workspace yet` };
  if (n <= 1000) return { rule: "company_size", points: 10, max, detail: `${n} people: mid-size, longer buying cycle` };
  return { rule: "company_size", points: 0, max, detail: `${n} people: enterprise, outside the ICP` };
}

export function scoreLead(lead: LeadInput): { score: number; reasons: ScoreReason[] } {
  const reasons = [segmentRule(lead), countryRule(lead), roleRule(lead), sizeRule(lead)];
  return { score: reasons.reduce((sum, r) => sum + r.points, 0), reasons };
}
