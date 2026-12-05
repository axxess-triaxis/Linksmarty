import type { Exclusion, Lead } from "../types";
import { findExclusion } from "../exclusions";
import { ConflictError, ExcludedLeadError, NotFoundError, type Store } from "./types";

const GUARDED = new Set(["approved", "sent"]);

export class MemoryStore implements Store {
  private leads = new Map<string, Lead>();
  private exclusions = new Map<string, Exclusion>();

  async listLeads(): Promise<Lead[]> {
    return [...this.leads.values()].map((l) => structuredClone(l));
  }

  async getLead(id: string): Promise<Lead | null> {
    const l = this.leads.get(id);
    return l ? structuredClone(l) : null;
  }

  async insertLeads(leads: Lead[]): Promise<void> {
    const exclusions = [...this.exclusions.values()];
    for (const l of leads) {
      if (GUARDED.has(l.status) && findExclusion(l, exclusions)) throw new ExcludedLeadError();
    }
    // Insert-only, like SQLite's primary key and Firestore's create().
    for (const l of leads) if (this.leads.has(l.id)) throw new Error(`Lead ${l.id} already exists`);
    for (const l of leads) this.leads.set(l.id, structuredClone(l));
  }

  async updateLead(id: string, patch: Partial<Omit<Lead, "id" | "version">>, expectVersion?: number): Promise<Lead> {
    const current = this.leads.get(id);
    if (!current) throw new NotFoundError("Lead");
    if (expectVersion !== undefined && current.version !== expectVersion) throw new ConflictError();
    const next: Lead = { ...current, ...structuredClone(patch), id, version: current.version + 1 };
    if (GUARDED.has(next.status) && findExclusion(next, [...this.exclusions.values()])) {
      throw new ExcludedLeadError();
    }
    this.leads.set(id, next);
    return structuredClone(next);
  }

  async listExclusions(): Promise<Exclusion[]> {
    return [...this.exclusions.values()].map((e) => ({ ...e }));
  }

  async addExclusion(exclusion: Exclusion): Promise<void> {
    if (this.exclusions.has(exclusion.id)) throw new Error(`Exclusion ${exclusion.id} already exists`);
    this.exclusions.set(exclusion.id, { ...exclusion });
  }

  async removeExclusion(id: string): Promise<void> {
    this.exclusions.delete(id);
  }
}
