"use client";

import Link from "next/link";
import { useActionState } from "react";
import { importLeads, type ImportState } from "../actions";

const initial: ImportState = { report: null, error: null };

export function ImportForm() {
  const [state, action, pending] = useActionState(importLeads, initial);
  const r = state.report;

  return (
    <>
      <form action={action} className="panel">
        <div className="form-row">
          <label>
            CSV file
            <input type="file" name="csvFile" accept=".csv,text/csv" />
          </label>
        </div>
        <p className="meta">or paste CSV text</p>
        <textarea name="csvText" aria-label="CSV text" placeholder="company,contact_name,email,phone,country,consent_basis,source" />
        <div className="actions">
          <button type="submit" className="primary" disabled={pending}>
            {pending ? "Importing…" : "Import"}
          </button>
        </div>
        {state.error ? <p className="error">{state.error}</p> : null}
      </form>

      {r ? (
        <section className="panel" aria-label="Import result" data-testid="import-result">
          <p>
            <strong>Imported {r.imported}</strong> · {r.rowErrors.length} with errors · {r.excluded.length} excluded ·{" "}
            {r.duplicates.length} duplicate
            {r.imported ? (
              <>
                {" "}
                · <Link href="/">Review them in the queue</Link>
              </>
            ) : null}
          </p>
          {r.fileErrors.map((e) => (
            <p key={e} className="error">
              {e}
            </p>
          ))}
          {r.rowErrors.length ? (
            <div className="table-wrap">
              <table aria-label="Rows with errors">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Company</th>
                    <th>Contact</th>
                    <th>Errors</th>
                  </tr>
                </thead>
                <tbody>
                  {r.rowErrors.map((e) => (
                    <tr key={e.line}>
                      <td>{e.line}</td>
                      <td>{e.raw.company}</td>
                      <td>{e.raw.contact_name}</td>
                      <td className="error">
                        {e.errors.map((m) => (
                          <div key={m}>{m}</div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {r.excluded.length ? (
            <>
              <h2 className="meta">Skipped: on the exclusion list</h2>
              <ul>
                {r.excluded.map((e) => (
                  <li key={e.line}>
                    Line {e.line}: {e.reason}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {r.duplicates.length ? (
            <>
              <h2 className="meta">Skipped: already in Linksmarty</h2>
              <ul>
                {r.duplicates.map((d) => (
                  <li key={d.line}>
                    Line {d.line}: {d.contactName}, {d.company}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
