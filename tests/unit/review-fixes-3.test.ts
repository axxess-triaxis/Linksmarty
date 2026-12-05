import { describe, expect, it } from "vitest";
import { parseLeadsCsv } from "@/lib/csv";
import { checkBasicAuth } from "@/lib/basic-auth";
import { LeadService, TransitionError } from "@/lib/service";
import { MemoryStore } from "@/lib/store/memory";
import { SqliteStore } from "@/lib/store/sqlite";
import { ConflictError, type Store } from "@/lib/store/types";
import type { Lead } from "@/lib/types";

const ONE = "company,contact_name,country\nAcme Realty,Ravi Iyer,IN\n";

describe("CSV: text after a closing quote", () => {
  it("is a file error, not a silently joined value", () => {
    const r = parseLeadsCsv('company,contact_name,country\n"Acme"junk,Asha Rao,IN\n');
    expect(r.rows).toEqual([]);
    expect(r.fileErrors).toEqual([
      'Line 2: unexpected text after a closing quote. Nothing was imported; put the whole value inside the quotes.',
    ]);
  });
  it("still accepts escaped quotes and quoted commas", () => {
    const r = parseLeadsCsv('company,contact_name,country\n"Acme ""Realty"", Inc",Asha Rao,IN\n');
    expect(r.fileErrors).toEqual([]);
    expect(r.rows[0].lead.company).toBe('Acme "Realty", Inc');
  });
});

describe("Basic auth scheme", () => {
  it("accepts the scheme name in any case", () => {
    const env = { LINKSMARTY_REQUIRE_AUTH: "true", LINKSMARTY_BASIC_AUTH_USER: "founder", LINKSMARTY_BASIC_AUTH_PASSWORD: "correct horse battery" };
    const creds = btoa("founder:correct horse battery");
    expect(checkBasicAuth(`basic ${creds}`, env)).toBe("allow");
    expect(checkBasicAuth(`BASIC ${creds}`, env)).toBe("allow");
  });
});

describe("MemoryStore insert semantics", () => {
  it("rejects an ID that already exists, for leads and exclusions", async () => {
    const store = new MemoryStore();
    await new LeadService(store).importCsv(ONE);
    const [lead] = await store.listLeads();
    await expect(store.insertLeads([{ ...lead, note: "overwritten" }])).rejects.toThrow(/already exists/);
    expect((await store.getLead(lead.id))!.note).not.toBe("overwritten");
    const ex = { id: "x", kind: "domain" as const, value: "a.in", note: "", createdAt: "" };
    await store.addExclusion(ex);
    await expect(store.addExclusion({ ...ex, value: "b.in" })).rejects.toThrow(/already exists/);
    expect((await store.listExclusions())[0].value).toBe("a.in");
  });
});

describe.each([
  ["MemoryStore", () => new MemoryStore()],
  ["SqliteStore", () => new SqliteStore(":memory:")],
] as [string, () => Store][])("races on %s", (_n, make) => {
  it("approve refuses a note version the founder did not see", async () => {
    const svc = new LeadService(make());
    await svc.importCsv(ONE);
    const [rendered] = await svc.listLeads();
    await svc.editNote(rendered.id, "Edited in another tab.");
    await expect(svc.approve(rendered.id, rendered.version)).rejects.toBeInstanceOf(ConflictError);
    const [now] = await svc.listLeads();
    expect(now.status).toBe("pending");
    expect((await svc.approve(now.id, now.version)).status).toBe("approved");
  });

  it("an exclusion added while an import runs still excludes the imported lead", async () => {
    const store = make();
    const svc = new LeadService(store);
    const realInsert = store.insertLeads.bind(store);
    let other: Promise<unknown> = Promise.resolve();
    store.insertLeads = async (leads: Lead[]) => {
      // Another tab adds an exclusion after the import read the list but before it inserts.
      store.insertLeads = realInsert;
      other = new LeadService(store).addExclusion("company", "Acme Realty");
      await new Promise((r) => setTimeout(r, 10));
      return realInsert(leads);
    };
    await svc.importCsv(ONE);
    await other;
    expect((await store.listLeads()).map((l) => l.status)).toEqual(["excluded"]);
  });

  it("two overlapping imports of the same file store each lead once", async () => {
    const svc = new LeadService(make());
    const csv = "company,contact_name,country\nAcme Realty,Ravi Iyer,IN\nPalm Clinic,Sara Ali,AE\n";
    const [a, b] = await Promise.all([svc.importCsv(csv), new LeadService((svc as unknown as { store: Store }).store).importCsv(csv)]);
    expect(a.imported + b.imported).toBe(2);
    expect(a.duplicates.length + b.duplicates.length).toBe(2);
    expect(await svc.listLeads()).toHaveLength(2);
  });

  it("concurrent markSent and editNote: exactly one wins and the state matches it", async () => {
    const store = make();
    const svc = new LeadService(store);
    await svc.importCsv(ONE);
    const [lead] = await svc.listLeads();
    const approved = await svc.approve(lead.id);
    const [sent, edit] = await Promise.allSettled([svc.markSent(lead.id), svc.editNote(lead.id, "Hi Ravi, new note.")]);
    expect([sent.status, edit.status].sort()).toEqual(["fulfilled", "rejected"]);
    const loser = (sent.status === "rejected" ? sent : edit) as PromiseRejectedResult;
    expect(loser.reason).toSatisfy((e: unknown) => e instanceof ConflictError || e instanceof TransitionError);
    const after = (await store.getLead(lead.id))!;
    if (sent.status === "fulfilled") {
      expect(after).toMatchObject({ status: "sent", note: approved.note });
      expect(after.sentAt).not.toBeNull();
    } else {
      expect(after).toMatchObject({ status: "pending", sentAt: null, note: "Hi Ravi, new note." });
    }
  });
});
