"use client";

import { useActionState } from "react";
import { addExclusion, type ExclusionState } from "../actions";

const initial: ExclusionState = { message: null, error: null };

export function ExclusionForm() {
  const [state, action, pending] = useActionState(addExclusion, initial);
  return (
    <form action={action} className="panel">
      <div className="form-row">
        <label>
          Kind
          <select name="kind" defaultValue="company">
            <option value="company">Company</option>
            <option value="domain">Domain</option>
            <option value="person">Person</option>
          </select>
        </label>
        <label>
          Value
          <input name="value" required placeholder="Company name, example.in, or a person" />
        </label>
        <label>
          Note (optional)
          <input name="note" placeholder="e.g. college friend" />
        </label>
        <button type="submit" className="primary" disabled={pending}>
          Add to exclusion list
        </button>
      </div>
      {state.error ? <p className="error">{state.error}</p> : null}
      {state.message ? (
        <p className="ok" role="status">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
