import { describe, expect, it } from "vitest";
import { parseLeadsCsv } from "@/lib/csv";

const TEMPLATE = `company,contact_name,email,phone,country,consent_basis,source
Example Pvt Ltd,Asha Rao,asha@example.in,+919876543210,IN,b2b_legitimate_interest,Vendor list Nov 2026
Example Trading LLC,Omar Khan,omar@example.ae,,AE,opt_in,Website form
`;

describe("parseLeadsCsv", () => {
  it("reads the AXXESS gtm/leads_template.csv unchanged", () => {
    const r = parseLeadsCsv(TEMPLATE);
    expect(r.fileErrors).toEqual([]);
    expect(r.rowErrors).toEqual([]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({
      line: 2,
      lead: { company: "Example Pvt Ltd", contactName: "Asha Rao", country: "IN", consentBasis: "b2b_legitimate_interest" },
    });
    expect(r.rows[1].lead.phone).toBe("");
  });

  it("reads the optional research columns and aliases", () => {
    const r = parseLeadsCsv(
      `company,contact_name,country,Title,segment,company_size,linkedin_url,domain\n` +
        `Acme Realty,Ravi Iyer,in,Founder,brokerage,11-50,https://www.linkedin.com/in/ravi-iyer/,acmerealty.in\n`,
    );
    expect(r.rowErrors).toEqual([]);
    expect(r.rows[0].lead).toMatchObject({
      role: "Founder",
      segment: "brokerage",
      companySize: 50,
      country: "IN",
      linkedinUrl: "https://www.linkedin.com/in/ravi-iyer/",
      domain: "acmerealty.in",
    });
  });

  it("reports validation errors per row with the file line number", () => {
    const r = parseLeadsCsv(
      `company,contact_name,email,phone,country,consent_basis,source,linkedin_url,company_size\n` +
        `Good Co,Asha Rao,asha@good.in,,IN,opt_in,x,,\n` +
        `,No Company,bad-email,abc,US,maybe,x,https://example.com/in/x,lots\n` +
        `Clinic,,,,AE,,,,\n`,
    );
    expect(r.rows.map((x) => x.line)).toEqual([2]);
    expect(r.rowErrors.map((e) => e.line)).toEqual([3, 4]);
    const line3 = r.rowErrors[0].errors.join(" | ");
    expect(line3).toContain("company is required");
    expect(line3).toContain("not a valid address");
    expect(line3).toContain("phone");
    expect(line3).toContain("country must be IN or AE");
    expect(line3).toContain("consent_basis");
    expect(line3).toContain("linkedin_url");
    expect(line3).toContain("company_size");
    expect(r.rowErrors[1].errors).toEqual([expect.stringContaining("contact_name is required")]);
  });

  it("reports a missing required column as a file error", () => {
    const r = parseLeadsCsv(`company,email\nA,a@b.in\n`);
    expect(r.rows).toEqual([]);
    expect(r.fileErrors[0]).toContain("contact_name, country");
  });

  it("ignores a BOM and blank lines", () => {
    const r = parseLeadsCsv(`﻿company,contact_name,country\n\nA,B C,AE\n\n`);
    expect(r.rows).toHaveLength(1);
  });
});
