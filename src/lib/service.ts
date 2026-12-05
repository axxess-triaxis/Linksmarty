import { randomUUID } from "node:crypto";
import type { Exclusion, ExclusionKind, Lead, LeadInput } from "./types";
import { EXCLUSION_KINDS } from "./types";
import { parseLeadsCsv, type RowError } from "./csv";
import { exclusionKey, findExclusion } from "./exclusions";
import { scoreLead } from "./icp";
import { defaultDrafter, NOTE_MAX, type NoteDrafter } from "./drafter";
import { companyKey, emailKey, linkedinKey, nameKey } from "./normalize";
import { ConflictError, ExcludedLeadError, NotFoundError, type Store } from "./store/types";

export class TransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransitionError";
  }
}

export interface ImportReport {
  imported: number;
  excluded: { line: number; company: string; contactName: string; reason: string }[];
  duplicates: { line: number; company: string; contactName: string }[];
  rowErrors: RowError[];
  fileErrors: string[];
}

function dedupeKeys(l: Pick<LeadInput, "company" | "contactName" | "email" | "linkedinUrl">): string[] {
  const keys = [`cn:${companyKey(l.company)}|${nameKey(l.contactName)}`];
  if (l.email) keys.push(`em:${emailKey(l.email)}`);
  const li = linkedinKey(l.linkedinUrl);
  if (li) keys.push(`li:${li}`);
  return keys;
}

/**
 * Imports and exclusion changes for one store run one at a time, so the
 * duplicate check and the exclusion check always see a settled list. This is
 * per process: Linksmarty runs as one local process or one Render instance.
 */
const storeLocks = new WeakMap<Store, Promise<unknown>>();

function withStoreLock<T>(store: Store, fn: () => Promise<T>): Promise<T> {
  const prev = storeLocks.get(store) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  storeLocks.set(
    store,
    run.catch(() => undefined),
  );
  return run;
}

/**
 * Business rules. The founder reviews every lead; nothing here sends,
 * connects or contacts anyone.
 */
export class LeadService {
  constructor(
    private readonly store: Store,
    private readonly drafter: NoteDrafter = defaultDrafter,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private ts(): string {
    return this.now().toISOString();
  }

  importCsv(text: string): Promise<ImportReport> {
    return withStoreLock(this.store, () => this.importCsvLocked(text));
  }

  private async importCsvLocked(text: string): Promise<ImportReport> {
    const parsed = parseLeadsCsv(text);
    const report: ImportReport = {
      imported: 0,
      excluded: [],
      duplicates: [],
      rowErrors: parsed.rowErrors,
      fileErrors: parsed.fileErrors,
    };
    if (parsed.fileErrors.length && !parsed.rows.length) return report;

    const exclusions = await this.store.listExclusions();
    const seen = new Set((await this.store.listLeads()).flatMap(dedupeKeys));
    const toInsert: Lead[] = [];

    for (const { line, lead } of parsed.rows) {
      const reason = findExclusion(lead, exclusions);
      if (reason) {
        // Excluded people are not stored at all: only the line is reported.
        report.excluded.push({ line, company: lead.company, contactName: lead.contactName, reason });
        continue;
      }
      const keys = dedupeKeys(lead);
      if (keys.some((k) => seen.has(k))) {
        report.duplicates.push({ line, company: lead.company, contactName: lead.contactName });
        continue;
      }
      keys.forEach((k) => seen.add(k));
      const { score, reasons } = scoreLead(lead);
      const at = this.ts();
      toInsert.push({
        ...lead,
        id: randomUUID(),
        score,
        scoreReasons: reasons,
        note: this.drafter.draft(lead),
        status: "pending",
        exclusionReason: null,
        createdAt: at,
        updatedAt: at,
        approvedAt: null,
        sentAt: null,
        version: 0,
      });
    }
    await this.store.insertLeads(toInsert);
    report.imported = toInsert.length;
    return report;
  }

  async listLeads(): Promise<Lead[]> {
    const leads = await this.store.listLeads();
    return leads.sort((a, b) => b.score - a.score || a.createdAt.localeCompare(b.createdAt));
  }

  private async get(id: string): Promise<Lead> {
    const lead = await this.store.getLead(id);
    if (!lead) throw new NotFoundError("Lead");
    return lead;
  }

  /** Re-checks the exclusion list; a match moves the lead to "excluded" and throws. */
  private async recheck(lead: Lead): Promise<void> {
    const reason = findExclusion(lead, await this.store.listExclusions());
    if (reason) {
      await this.store.updateLead(lead.id, { status: "excluded", exclusionReason: reason, updatedAt: this.ts() }, lead.version);
      throw new ExcludedLeadError(`Blocked: ${reason}`);
    }
  }

  /**
   * expectedVersion is the version the founder's card showed. If the lead
   * (for example its note) changed since, the approval is refused so the
   * founder never approves text they did not see.
   */
  async approve(id: string, expectedVersion?: number): Promise<Lead> {
    const lead = await this.get(id);
    if (expectedVersion !== undefined && lead.version !== expectedVersion) {
      throw new ConflictError("This lead changed since you opened it (perhaps in another tab); review it again before approving");
    }
    if (lead.status !== "pending" && lead.status !== "rejected") {
      throw new TransitionError(`Only pending or rejected leads can be approved (this one is ${lead.status})`);
    }
    if (!lead.note.trim()) throw new TransitionError("Write a note before approving");
    await this.recheck(lead);
    const at = this.ts();
    return this.store.updateLead(id, { status: "approved", approvedAt: at, updatedAt: at }, lead.version);
  }

  async reject(id: string): Promise<Lead> {
    const lead = await this.get(id);
    if (lead.status !== "pending" && lead.status !== "approved") {
      throw new TransitionError(`Only pending or approved leads can be rejected (this one is ${lead.status})`);
    }
    return this.store.updateLead(id, { status: "rejected", approvedAt: null, updatedAt: this.ts() }, lead.version);
  }

  /** expectedVersion is the version the card showed; a stale save is refused, never overwriting a newer note. */
  async editNote(id: string, note: string, expectedVersion?: number): Promise<Lead> {
    const lead = await this.get(id);
    if (expectedVersion !== undefined && lead.version !== expectedVersion) {
      throw new ConflictError(
        "Another tab saved a different note. Your edit is still here; reload to see the saved note, or save again to replace it",
      );
    }
    if (lead.status === "sent" || lead.status === "excluded") {
      throw new TransitionError(`A ${lead.status} lead's note can no longer be edited`);
    }
    const trimmed = note.trim();
    if (!trimmed) throw new TransitionError("The note cannot be empty");
    if (trimmed.length > NOTE_MAX) throw new TransitionError(`The note is ${trimmed.length} characters; LinkedIn allows ${NOTE_MAX}`);
    // Editing an approved note sends it back for approval of the new text.
    return this.store.updateLead(id, {
      note: trimmed,
      status: lead.status === "approved" ? "pending" : lead.status,
      approvedAt: lead.status === "approved" ? null : lead.approvedAt,
      updatedAt: this.ts(),
    }, lead.version);
  }

  /** The founder sent the note by hand on LinkedIn; record when. */
  async markSent(id: string): Promise<Lead> {
    const lead = await this.get(id);
    if (lead.status !== "approved") {
      throw new TransitionError(`Only approved leads can be marked sent (this one is ${lead.status})`);
    }
    await this.recheck(lead);
    const at = this.ts();
    return this.store.updateLead(id, { status: "sent", sentAt: at, updatedAt: at }, lead.version);
  }

  async listExclusions(): Promise<Exclusion[]> {
    return this.store.listExclusions();
  }

  /** Adds an exclusion and moves every matching lead that is not yet sent to "excluded". */
  addExclusion(kind: string, value: string, note = ""): Promise<{ exclusion: Exclusion; newlyExcluded: number }> {
    return withStoreLock(this.store, () => this.addExclusionLocked(kind, value, note));
  }

  private async addExclusionLocked(
    kind: string,
    value: string,
    note: string,
  ): Promise<{ exclusion: Exclusion; newlyExcluded: number }> {
    if (!(EXCLUSION_KINDS as readonly string[]).includes(kind)) throw new TransitionError(`Unknown exclusion kind "${kind}"`);
    const v = value.trim();
    if (!v || !exclusionKey(kind as ExclusionKind, v)) throw new TransitionError("Enter a company, domain or person to exclude");
    const exclusion: Exclusion = { id: randomUUID(), kind: kind as ExclusionKind, value: v, note: note.trim(), createdAt: this.ts() };
    await this.store.addExclusion(exclusion);

    let newlyExcluded = 0;
    for (const listed of await this.store.listLeads()) {
      // A lead can change in another tab while this loop runs: on a conflict,
      // re-read it and try again rather than skip it or stop the loop.
      for (let attempt = 0; attempt < 5; attempt++) {
        const lead = attempt === 0 ? listed : await this.store.getLead(listed.id);
        if (!lead || lead.status === "sent" || lead.status === "excluded") break;
        const reason = findExclusion(lead, [exclusion]);
        if (!reason) break;
        try {
          await this.store.updateLead(
            lead.id,
            { status: "excluded", exclusionReason: reason, approvedAt: null, updatedAt: this.ts() },
            lead.version,
          );
          newlyExcluded++;
          break;
        } catch (err) {
          if (!(err instanceof ConflictError) || attempt === 4) throw err;
        }
      }
    }
    return { exclusion, newlyExcluded };
  }

  /** Removing an exclusion does not un-exclude leads: re-import them if wanted. */
  async removeExclusion(id: string): Promise<void> {
    await this.store.removeExclusion(id);
  }
}
