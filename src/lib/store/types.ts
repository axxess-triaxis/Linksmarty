import type { Exclusion, Lead } from "../types";

/**
 * Storage behind an interface. Local dev and tests use the SQLite or memory
 * store; hosted deploys use the Firestore store (firestore.ts).
 *
 * Every store must refuse to put a lead that matches the exclusion list into
 * "approved" or "sent", even if the caller skipped the service-layer check.
 */
export interface Store {
  listLeads(): Promise<Lead[]>;
  getLead(id: string): Promise<Lead | null>;
  insertLeads(leads: Lead[]): Promise<void>;
  /** Throws ExcludedLeadError when the patch would approve or send an excluded lead. */
  updateLead(id: string, patch: Partial<Omit<Lead, "id">>): Promise<Lead>;
  listExclusions(): Promise<Exclusion[]>;
  addExclusion(exclusion: Exclusion): Promise<void>;
  removeExclusion(id: string): Promise<void>;
}

export class ExcludedLeadError extends Error {
  constructor(message = "This lead matches the exclusion list and cannot be approved or sent") {
    super(message);
    this.name = "ExcludedLeadError";
  }
}

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}
