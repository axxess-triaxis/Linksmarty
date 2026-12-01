import { describe, expect, it } from "vitest";
import { exclusionKey, findExclusion } from "@/lib/exclusions";
import { companyKey, domainKey, linkedinKey } from "@/lib/normalize";
import type { Exclusion } from "@/lib/types";

const lead = {
  company: "Example Pvt. Ltd.",
  contactName: "Asha Rao",
  email: "asha@mail.example.in",
  domain: "",
  linkedinUrl: "https://in.linkedin.com/in/Asha-Rao/?trk=x",
};

const ex = (kind: Exclusion["kind"], value: string): Exclusion => ({ id: value, kind, value, note: "", createdAt: "" });

describe("normalisation", () => {
  it("strips legal suffixes from company names", () => {
    expect(companyKey("Example Pvt. Ltd.")).toBe("example");
    expect(companyKey("Example Trading L.L.C")).toBe("example trading");
    expect(companyKey("Hummingbird Clinic FZ-LLC")).toBe("hummingbird clinic");
    expect(companyKey("Gupta & Sen")).toBe("gupta and sen");
  });
  it("normalises domains and LinkedIn URLs", () => {
    expect(domainKey("https://www.Example.ae/contact")).toBe("example.ae");
    expect(domainKey("@example.ae")).toBe("example.ae");
    expect(linkedinKey("https://www.linkedin.com/in/asha-rao/")).toBe("linkedin.com/in/asha-rao");
    expect(exclusionKey("person", "Asha@Example.in")).toBe("asha@example.in");
  });
});

describe("findExclusion", () => {
  it("returns null when nothing matches", () => {
    expect(findExclusion(lead, [ex("company", "Other"), ex("domain", "other.in"), ex("person", "Ravi")])).toBeNull();
  });
  it("matches a company despite suffix and case differences", () => {
    expect(findExclusion(lead, [ex("company", "EXAMPLE private limited")])).toContain("Company");
  });
  it("matches a domain and its subdomains via the email", () => {
    expect(findExclusion(lead, [ex("domain", "example.in")])).toContain("Domain");
    expect(findExclusion(lead, [ex("domain", "www.example.in")])).toContain("Domain");
    expect(findExclusion(lead, [ex("domain", "ample.in")])).toBeNull();
  });
  it("matches a person by name, email or LinkedIn URL", () => {
    expect(findExclusion(lead, [ex("person", "asha  rao")])).toContain("Person");
    expect(findExclusion(lead, [ex("person", "ASHA@mail.example.in")])).toContain("Person");
    expect(findExclusion(lead, [ex("person", "linkedin.com/in/asha-rao")])).toContain("Person");
  });
});
