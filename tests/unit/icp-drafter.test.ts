import { describe, expect, it } from "vitest";
import { scoreLead } from "@/lib/icp";
import { NOTE_MAX, TemplateDrafter } from "@/lib/drafter";
import type { LeadInput } from "@/lib/types";

const base: LeadInput = {
  company: "Acme Realty",
  contactName: "Ravi Iyer",
  email: "",
  phone: "",
  country: "IN",
  consentBasis: "",
  source: "",
  role: "Founder",
  segment: "",
  companySize: 25,
  domain: "",
  linkedinUrl: "",
};

describe("scoreLead", () => {
  it("gives 100 to an ideal lead, with one reason per rule", () => {
    const { score, reasons } = scoreLead(base);
    expect(score).toBe(100);
    expect(reasons.map((r) => r.rule)).toEqual(["segment", "country", "role", "company_size"]);
    expect(reasons[0].detail).toContain("inferred from the company name");
  });

  it("explains every zero", () => {
    const { score, reasons } = scoreLead({ ...base, company: "Blue Widgets", country: "US", role: "", companySize: null });
    expect(score).toBe(0);
    expect(reasons.map((r) => r.detail)).toEqual([
      "Segment unknown: no segment column and the name gives no clue",
      "US: outside India and the UAE",
      "Role unknown",
      "Company size unknown",
    ]);
  });

  it("scores managers, clinics and size bands", () => {
    const r = scoreLead({ ...base, company: "X", segment: "Private clinic", country: "AE", role: "Practice Manager", companySize: 5 });
    expect(r.reasons.map((x) => x.points)).toEqual([30, 20, 15, 10]);
    expect(r.score).toBe(75);
    expect(scoreLead({ ...base, companySize: 5000 }).reasons[3].points).toBe(0);
    expect(scoreLead({ ...base, segment: "software" }).reasons[0].points).toBe(0);
  });
});

describe("TemplateDrafter", () => {
  const d = new TemplateDrafter();
  it("drafts a segment-specific note with the first name and company", () => {
    const note = d.draft(base);
    expect(note).toMatch(/^Hi Ravi,/);
    expect(note).toContain("real estate teams in India");
    expect(note).toContain("Acme Realty");
    expect(note.length).toBeLessThanOrEqual(NOTE_MAX);
  });
  it("uses the clinic template and stays within the LinkedIn limit for long names", () => {
    const note = d.draft({ ...base, company: "Clinic ".repeat(40), country: "AE" });
    expect(note).toContain("private clinics in the UAE");
    expect(note).toContain("your team");
    expect(note.length).toBeLessThanOrEqual(NOTE_MAX);
  });
  it("accepts custom templates", () => {
    const custom = new TemplateDrafter({ brokerage: "Hey {first} at {company}", clinic: "", other: "" });
    expect(custom.draft(base)).toBe("Hey Ravi at Acme Realty");
  });
});
