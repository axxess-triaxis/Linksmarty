import { OPTIONAL_COLUMNS, TEMPLATE_COLUMNS } from "@/lib/csv";
import { ImportForm } from "./import-form";

export default function ImportPage() {
  return (
    <>
      <h1>Import leads</h1>
      <div className="panel">
        <p>
          Use the AXXESS lead template header: <code>{TEMPLATE_COLUMNS.join(",")}</code>. Optional research columns:{" "}
          <code>{OPTIONAL_COLUMNS.join(", ")}</code>. <code>company</code>, <code>contact_name</code> and{" "}
          <code>country</code> (IN or AE) are required.
        </p>
        <p className="meta">
          Add leads you researched yourself. Do not paste data scraped from LinkedIn. Rows that match the exclusion list
          are skipped and not stored.
        </p>
      </div>
      <ImportForm />
    </>
  );
}
