import { connection } from "next/server";
import { LeadService } from "@/lib/service";
import { getStore } from "@/lib/store";
import { removeExclusion } from "../actions";
import { ExclusionForm } from "./exclusion-form";

export default async function ExclusionsPage() {
  await connection();
  const exclusions = await new LeadService(await getStore()).listExclusions();

  return (
    <>
      <h1>Exclusion list</h1>
      <div className="panel">
        <p>
          The founder&apos;s own network is never contacted. Add companies, domains and people here. A lead that matches
          is skipped at import, and checked again before it can be approved or marked sent.
        </p>
        <p className="meta">
          People match by full name, email or LinkedIn profile link. Companies match ignoring case and legal suffixes
          like Pvt Ltd or LLC. Domains also match their subdomains.
        </p>
      </div>
      <ExclusionForm />
      <section className="panel">
        {exclusions.length === 0 ? (
          <p>The exclusion list is empty.</p>
        ) : (
          <div className="table-wrap">
            <table aria-label="Exclusions">
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Value</th>
                  <th>Note</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {exclusions.map((e) => (
                  <tr key={e.id}>
                    <td>{e.kind}</td>
                    <td>{e.value}</td>
                    <td>{e.note}</td>
                    <td>
                      <form action={removeExclusion.bind(null, e.id)}>
                        <button type="submit">Remove</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="meta">Removing an entry does not bring back leads it excluded, and re-importing them skips them as duplicates (see README).</p>
      </section>
    </>
  );
}
