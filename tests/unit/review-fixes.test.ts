import { describe, expect, it } from "vitest";
import { scoreLead } from "@/lib/icp";
import { linkedinKey } from "@/lib/normalize";
import { LeadService } from "@/lib/service";
import { MemoryStore } from "@/lib/store/memory";
import type { LeadInput } from "@/lib/types";

const base: LeadInput = {
  company: "Acme Realty", contactName: "Ravi Iyer", email: "", phone: "", country: "IN", consentBasis: "",
  source: "", role: "", segment: "", companySize: null, domain: "", linkedinUrl: "",
};

describe("review fixes", () => {
  it("scores Vice President as a manager, President as a decision maker", () => {
    expect(scoreLead({ ...base, role: "Vice President, Sales" }).reasons[2].points).toBe(15);
    expect(scoreLead({ ...base, role: "VP" }).reasons[2].points).toBe(15);
    expect(scoreLead({ ...base, role: "President" }).reasons[2].points).toBe(30);
  });

  it("does not throw on malformed percent-encoding in a LinkedIn URL", () => {
    expect(linkedinKey("https://www.linkedin.com/in/%zz")).toBe("linkedin.com/in/%zz");
  });

  it("imports the rest of the file when one row has a malformed LinkedIn URL", async () => {
    const svc = new LeadService(new MemoryStore());
    const r = await svc.importCsv(
      "company,contact_name,country,linkedin_url\nA Realty,Asha Rao,IN,https://www.linkedin.com/in/%\nB Realty,Omar Khan,AE,\n",
    );
    expect(r.imported).toBe(2);
  });
});
