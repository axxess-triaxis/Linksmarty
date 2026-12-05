import { describe, expect, it } from "vitest";
import { csvTooLarge, MAX_CSV_BYTES, parseLeadsCsv } from "@/lib/csv";
import { LeadService } from "@/lib/service";
import { MemoryStore } from "@/lib/store/memory";
import { SqliteStore } from "@/lib/store/sqlite";
import { ConflictError, type Store } from "@/lib/store/types";

describe("CSV size is measured in UTF-8 bytes", () => {
  it("rejects multibyte text over 2 MB even when it has fewer than 2M characters", () => {
    const text = "अ".repeat(700_000); // 700,000 characters, 2,100,000 bytes
    expect(text.length).toBeLessThan(MAX_CSV_BYTES);
    expect(csvTooLarge(text)).toBe(true);
    expect(csvTooLarge("a".repeat(MAX_CSV_BYTES))).toBe(false);
  });
});

describe("duplicate normalized headers", () => {
  it("is a file error naming the columns", () => {
    const r = parseLeadsCsv("company,contact_name,name,country\nAcme,Asha Rao,Omar Khan,IN\n");
    expect(r.rows).toEqual([]);
    expect(r.fileErrors).toEqual([
      'Columns "contact_name" and "name" both mean contact_name. Keep one of them and import again.',
    ]);
  });

  it("allows many distinct extra columns and blank headers", () => {
    const extras = Array.from({ length: 5000 }, (_, i) => `extra_${i}`);
    const head = ["company", "contact_name", "country", "", "", ...extras].join(",");
    const r = parseLeadsCsv(`${head}\nAcme,Asha Rao,IN\n`);
    expect(r.fileErrors.filter((e) => e.includes("both mean"))).toEqual([]);
  });
});

describe.each([
  ["MemoryStore", () => new MemoryStore()],
  ["SqliteStore", () => new SqliteStore(":memory:")],
] as [string, () => Store][])("stale note save on %s", (_n, make) => {
  it("refuses to overwrite a note saved after the card was rendered", async () => {
    const svc = new LeadService(make());
    await svc.importCsv("company,contact_name,country\nAcme Realty,Ravi Iyer,IN\n");
    const [rendered] = await svc.listLeads();
    await svc.editNote(rendered.id, "Newer note from another tab.");
    await expect(svc.editNote(rendered.id, "Old text from a stale card.", rendered.version)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await svc.listLeads())[0].note).toBe("Newer note from another tab.");
  });
});
