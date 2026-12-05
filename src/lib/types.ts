export const LEAD_STATUSES = ["pending", "approved", "rejected", "sent", "excluded"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export type Segment = "brokerage" | "clinic" | "other";

export interface ScoreReason {
  rule: "segment" | "country" | "role" | "company_size";
  points: number;
  max: number;
  detail: string;
}

/** A lead as parsed from one CSV row, before it is stored. */
export interface LeadInput {
  company: string;
  contactName: string;
  email: string;
  phone: string;
  country: string;
  consentBasis: string;
  source: string;
  role: string;
  segment: string;
  companySize: number | null;
  domain: string;
  linkedinUrl: string;
}

export interface Lead extends LeadInput {
  id: string;
  score: number;
  scoreReasons: ScoreReason[];
  note: string;
  status: LeadStatus;
  exclusionReason: string | null;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  sentAt: string | null;
  /** Bumped by the store on every update; used to refuse stale writes. */
  version: number;
}

export const EXCLUSION_KINDS = ["company", "domain", "person"] as const;
export type ExclusionKind = (typeof EXCLUSION_KINDS)[number];

export interface Exclusion {
  id: string;
  kind: ExclusionKind;
  /** What the founder typed, shown in the UI. */
  value: string;
  note: string;
  createdAt: string;
}
