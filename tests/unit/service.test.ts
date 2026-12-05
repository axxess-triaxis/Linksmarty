import { beforeEach, describe, expect, it } from "vitest";
import { LeadService, TransitionError } from "@/lib/service";
import { MemoryStore } from "@/lib/store/memory";
import { SqliteStore } from "@/lib/store/sqlite";
import { FirestoreStore } from "@/lib/store/firestore";
import { ExcludedLeadError, type Store } from "@/lib/store/types";

const CSV = `company,contact_name,email,phone,country,consent_basis,source,role,linkedin_url
Acme Realty,Ravi Iyer,ravi@acmerealty.in,,IN,b2b_legitimate_interest,site,Founder,https://www.linkedin.com/in/ravi-iyer
Palm Clinic,Sara Ali,sara@palmclinic.ae,,AE,opt_in,form,Practice Manager,
Friend Co,Neha Shah,neha@friendco.in,,IN,opt_in,x,CEO,
Bad Row,,,,US,,,,
`;

const stores: [string, () => Store][] = [
  ["MemoryStore", () => new MemoryStore()],
  ["SqliteStore", () => new SqliteStore(":memory:")],
];
// The Firestore store runs the same contract against the emulator only
// (pnpm test:firestore starts it). Each test gets fresh, prefixed collections.
if (process.env.FIRESTORE_EMULATOR_HOST) {
  let n = 0;
  stores.push(["FirestoreStore", () => new FirestoreStore(`t${Date.now()}_${n++}_`)]);
}

describe.each(stores)("LeadService on %s", (_name, makeStore) => {
  let store: Store;
  let svc: LeadService;
  let clock: Date;

  beforeEach(() => {
    store = makeStore();
    clock = new Date("2026-12-01T10:00:00.000Z");
    svc = new LeadService(store, undefined, () => clock);
  });

  async function byCompany(company: string) {
    return (await svc.listLeads()).find((l) => l.company === company)!;
  }

  it("imports valid rows, reports bad rows, skips excluded rows and duplicates", async () => {
    await svc.addExclusion("company", "Friend Co Pvt Ltd");
    const report = await svc.importCsv(CSV);
    expect(report.imported).toBe(2);
    expect(report.rowErrors.map((e) => e.line)).toEqual([5]);
    expect(report.excluded).toEqual([
      { line: 4, company: "Friend Co", contactName: "Neha Shah", reason: 'Company "Friend Co Pvt Ltd" is on the exclusion list' },
    ]);
    const leads = await svc.listLeads();
    expect(leads.map((l) => l.company)).toEqual(["Acme Realty", "Palm Clinic"]); // sorted by score
    expect(leads[0]).toMatchObject({ status: "pending", score: 80 });
    expect(leads[0].note).toMatch(/^Hi Ravi,/);

    const again = await svc.importCsv(CSV);
    expect(again.imported).toBe(0);
    expect(again.duplicates).toHaveLength(2);
  });

  it("approves, edits and marks sent by hand with a timestamp", async () => {
    await svc.importCsv(CSV);
    const acme = await byCompany("Acme Realty");
    const approved = await svc.approve(acme.id);
    expect(approved.status).toBe("approved");
    expect(approved.approvedAt).toBe("2026-12-01T10:00:00.000Z");

    // Editing an approved note sends it back for approval.
    const edited = await svc.editNote(acme.id, "  Hi Ravi, new text.  ");
    expect(edited).toMatchObject({ note: "Hi Ravi, new text.", status: "pending", approvedAt: null });
    await expect(svc.markSent(acme.id)).rejects.toBeInstanceOf(TransitionError);

    await svc.approve(acme.id);
    clock = new Date("2026-12-01T11:30:00.000Z");
    const sent = await svc.markSent(acme.id);
    expect(sent).toMatchObject({ status: "sent", sentAt: "2026-12-01T11:30:00.000Z" });
    await expect(svc.editNote(acme.id, "x")).rejects.toBeInstanceOf(TransitionError);
    await expect(svc.reject(acme.id)).rejects.toBeInstanceOf(TransitionError);
  });

  it("rejects and allows re-approval of a rejected lead", async () => {
    await svc.importCsv(CSV);
    const palm = await byCompany("Palm Clinic");
    expect((await svc.reject(palm.id)).status).toBe("rejected");
    expect((await svc.approve(palm.id)).status).toBe("approved");
  });

  it("validates note length and emptiness", async () => {
    await svc.importCsv(CSV);
    const acme = await byCompany("Acme Realty");
    await expect(svc.editNote(acme.id, "   ")).rejects.toThrow("cannot be empty");
    await expect(svc.editNote(acme.id, "x".repeat(301))).rejects.toThrow("LinkedIn allows 300");
  });

  it("re-checks exclusions before approval: an exclusion added after import blocks approval", async () => {
    await svc.importCsv(CSV);
    const acme = await byCompany("Acme Realty");
    // Added straight to the store so the lead is still pending when approve() runs.
    await store.addExclusion({ id: "x1", kind: "domain", value: "acmerealty.in", note: "", createdAt: "" });
    await expect(svc.approve(acme.id)).rejects.toBeInstanceOf(ExcludedLeadError);
    const after = await byCompany("Acme Realty");
    expect(after.status).toBe("excluded");
    expect(after.exclusionReason).toContain("acmerealty.in");
    await expect(svc.approve(acme.id)).rejects.toBeInstanceOf(TransitionError);
  });

  it("re-checks exclusions before marking sent", async () => {
    await svc.importCsv(CSV);
    const acme = await byCompany("Acme Realty");
    await svc.approve(acme.id);
    await store.addExclusion({ id: "x1", kind: "person", value: "https://www.linkedin.com/in/ravi-iyer/", note: "", createdAt: "" });
    await expect(svc.markSent(acme.id)).rejects.toBeInstanceOf(ExcludedLeadError);
    expect((await byCompany("Acme Realty")).status).toBe("excluded");
  });

  it("adding an exclusion moves matching pending and approved leads to excluded, but not sent ones", async () => {
    await svc.importCsv(CSV);
    const acme = await byCompany("Acme Realty");
    const palm = await byCompany("Palm Clinic");
    await svc.approve(palm.id);
    await svc.approve(acme.id);
    await svc.markSent(acme.id);
    const r1 = await svc.addExclusion("person", "Sara Ali");
    expect(r1.newlyExcluded).toBe(1);
    expect((await byCompany("Palm Clinic")).status).toBe("excluded");
    const r2 = await svc.addExclusion("company", "Acme Realty");
    expect(r2.newlyExcluded).toBe(0);
    expect((await byCompany("Acme Realty")).status).toBe("sent");
  });

  it("the store itself refuses to approve an excluded lead, even bypassing the service", async () => {
    await svc.importCsv(CSV);
    const acme = await byCompany("Acme Realty");
    await store.addExclusion({ id: "x1", kind: "company", value: "ACME REALTY LLC", note: "", createdAt: "" });
    await expect(store.updateLead(acme.id, { status: "approved" })).rejects.toBeInstanceOf(ExcludedLeadError);
    await expect(store.updateLead(acme.id, { status: "sent", sentAt: "t" })).rejects.toBeInstanceOf(ExcludedLeadError);
    expect((await store.getLead(acme.id))!.status).toBe("pending");
  });

  it("rejects bad exclusion input", async () => {
    await expect(svc.addExclusion("planet", "x")).rejects.toBeInstanceOf(TransitionError);
    await expect(svc.addExclusion("domain", "  ")).rejects.toBeInstanceOf(TransitionError);
  });

  it("removes an exclusion", async () => {
    const { exclusion } = await svc.addExclusion("domain", "x.in");
    await svc.removeExclusion(exclusion.id);
    expect(await svc.listExclusions()).toEqual([]);
  });
});
