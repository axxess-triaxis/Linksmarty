import { describe, expect, it } from "vitest";
import { parseLeadsCsv } from "@/lib/csv";
import { scoreLead } from "@/lib/icp";
import { companyKey, nameKey } from "@/lib/normalize";
import { findExclusion } from "@/lib/exclusions";
import { checkBasicAuth } from "@/lib/basic-auth";
import { LeadService } from "@/lib/service";
import { MemoryStore } from "@/lib/store/memory";
import { SqliteStore } from "@/lib/store/sqlite";
import { ConflictError, type Store } from "@/lib/store/types";
import type { LeadInput } from "@/lib/types";

describe("CSV structure", () => {
  it("reports physical file lines after blank lines and multi-line quoted fields", () => {
    const r = parseLeadsCsv(
      'company,contact_name,country,source\n\nA Co,Asha Rao,IN,"two\nlines"\n,,,\nB Co,,AE,x\n',
    );
    expect(r.rows.map((x) => x.line)).toEqual([3]);
    expect(r.rowErrors.map((e) => e.line)).toEqual([6]);
  });

  it("rejects rows whose column count differs from the header", () => {
    const r = parseLeadsCsv("company,contact_name,country\nAcme, Inc,Asha Rao,IN\nShort Co,Omar\nOk Co,Ravi Iyer,IN\n");
    expect(r.rows.map((x) => x.line)).toEqual([4]);
    expect(r.rowErrors.map((e) => [e.line, e.errors[0]])).toEqual([
      [2, "has 4 columns but the header has 3; quote values that contain commas"],
      [3, "has 2 columns but the header has 3; quote values that contain commas"],
    ]);
  });

  it("imports nothing from a file with an unclosed quote", async () => {
    const csv = 'company,contact_name,country,source\nGood Co,Ravi Iyer,IN,x\nAcme,Asha Rao,IN,"unfinished\nNext Co,Omar Khan,AE,y\n';
    const r = parseLeadsCsv(csv);
    expect(r.fileErrors).toEqual([
      "Line 3: a quoted value is never closed. Nothing was imported; fix the quote and import again.",
    ]);
    expect(r.rows).toEqual([]);
    const report = await new LeadService(new MemoryStore()).importCsv(csv);
    expect(report.imported).toBe(0);
  });
});

describe("non-Latin identity keys", () => {
  it("keeps Arabic and Devanagari letters", () => {
    expect(nameKey("أحمد محمد")).toBe("أحمد محمد");
    expect(nameKey("أحمد محمد")).not.toBe(nameKey("عمر علي"));
    expect(companyKey("राज रियल्टी Pvt Ltd")).toBe("राज रियल्टी");
    expect(nameKey("Café Ünal")).toBe("cafe unal");
  });

  it("does not treat two Arabic-named contacts at one company as duplicates, and matches Arabic exclusions", async () => {
    const svc = new LeadService(new MemoryStore());
    const r = await svc.importCsv("company,contact_name,country,email\nشركة,أحمد محمد,AE,a@x.ae\nشركة,عمر علي,AE,o@x.ae\n");
    expect(r.imported).toBe(2);
    const lead = { company: "شركة", contactName: "عمر علي", email: "", domain: "", linkedinUrl: "" };
    expect(findExclusion(lead, [{ id: "1", kind: "person", value: "عمر علي", note: "", createdAt: "" }])).not.toBeNull();
  });
});

describe("Basic auth", () => {
  it("decodes UTF-8 credentials", () => {
    const env = { LINKSMARTY_REQUIRE_AUTH: "true", LINKSMARTY_BASIC_AUTH_USER: "founder", LINKSMARTY_BASIC_AUTH_PASSWORD: "café-long-password" };
    const bytes = new TextEncoder().encode("founder:café-long-password");
    const header = "Basic " + btoa(String.fromCharCode(...bytes));
    expect(checkBasicAuth(header, env)).toBe("allow");
    expect(checkBasicAuth("Basic " + btoa("founder:caf\xe9-long-password"), env)).toBe("challenge");
  });
});

describe("role seniority", () => {
  const base: LeadInput = {
    company: "Acme Realty", contactName: "Ravi Iyer", email: "", phone: "", country: "IN", consentBasis: "",
    source: "", role: "", segment: "", companySize: null, domain: "", linkedinUrl: "",
  };
  const pts = (role: string) => scoreLead({ ...base, role }).reasons[2].points;
  it("scores every VP variant as a manager", () => {
    for (const r of ["VP", "SVP Sales", "EVP", "Vice-President", "Vice President, Sales"]) expect(pts(r), r).toBe(15);
  });
  it("keeps decision makers in combined titles", () => {
    expect(pts("Founder & VP Sales")).toBe(30);
    expect(pts("CEO and Vice President")).toBe(30);
    expect(pts("President")).toBe(30);
  });
});

describe.each([
  ["MemoryStore", () => new MemoryStore()],
  ["SqliteStore", () => new SqliteStore(":memory:")],
] as [string, () => Store][])("stale writes on %s", (_n, make) => {
  it("refuses an update whose expected status is out of date", async () => {
    const store = make();
    const svc = new LeadService(store);
    await svc.importCsv("company,contact_name,country\nAcme Realty,Ravi Iyer,IN\n");
    const [lead] = await svc.listLeads();
    await svc.approve(lead.id);
    await svc.markSent(lead.id);
    // A note edit that read the lead while it was still "approved":
    await expect(store.updateLead(lead.id, { status: "pending", sentAt: null }, lead.version)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await store.getLead(lead.id))!.status).toBe("sent");
  });

  it("refuses to approve a note that was edited after it was read", async () => {
    const store = make();
    const svc = new LeadService(store);
    await svc.importCsv("company,contact_name,country\nAcme Realty,Ravi Iyer,IN\n");
    const [read] = await svc.listLeads();
    await svc.editNote(read.id, "Edited in another tab."); // status stays pending
    await expect(store.updateLead(read.id, { status: "approved" }, read.version)).rejects.toBeInstanceOf(ConflictError);
    expect((await store.getLead(read.id))!.status).toBe("pending");
  });

  it("addExclusion still excludes every match when one lead changes mid-loop", async () => {
    const store = make();
    const svc = new LeadService(store);
    await svc.importCsv("company,contact_name,country\nAcme Realty,Ravi Iyer,IN\nAcme Realty,Sara Ali,IN\n");
    const leads = await svc.listLeads();
    // Simulate another tab editing the first lead right after addExclusion lists the leads.
    const realList = store.listLeads.bind(store);
    let fired = false;
    store.listLeads = async () => {
      const out = await realList();
      if (!fired && out.length === 2 && (await store.listExclusions()).length === 1) {
        fired = true;
        // A note edit in another tab bumps the version, so addExclusion's write conflicts.
        await svc.editNote(leads[0].id, "Changed elsewhere.");
      }
      return out;
    };
    const r = await svc.addExclusion("company", "Acme Realty");
    store.listLeads = realList;
    expect(r.newlyExcluded).toBe(2);
    expect((await realList()).map((l) => l.status)).toEqual(["excluded", "excluded"]);
  });

  it("concurrent markSent and editNote never lose the sent record", async () => {
    const store = make();
    const svc = new LeadService(store);
    await svc.importCsv("company,contact_name,country\nAcme Realty,Ravi Iyer,IN\n");
    const [lead] = await svc.listLeads();
    await svc.approve(lead.id);
    await Promise.allSettled([svc.markSent(lead.id), svc.editNote(lead.id, "Hi Ravi, new note.")]);
    const after = (await store.getLead(lead.id))!;
    if (after.status === "sent") expect(after.sentAt).not.toBeNull();
    else expect(after).toMatchObject({ status: "pending", sentAt: null, note: "Hi Ravi, new note." });
  });
});
