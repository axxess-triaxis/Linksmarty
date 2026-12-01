"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import type { Lead } from "@/lib/types";
import { NOTE_FREE_ACCOUNT_MAX, NOTE_MAX } from "@/lib/drafter";
import { approveLead, markSentByHand, rejectLead, saveNote, type ActionResult } from "./actions";

function fmt(ts: string | null) {
  return ts ? new Date(ts).toLocaleString() : "";
}

const noSubscribe = () => () => {};

export function LeadCard({ lead }: { lead: Lead }) {
  // true only after React has hydrated this card; tests wait on data-hydrated.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [note, setNote] = useState(lead.note);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = note.trim() !== lead.note;
  const editable = lead.status !== "sent" && lead.status !== "excluded";

  function act(fn: () => Promise<ActionResult>, done: string) {
    setMessage(null);
    startTransition(async () => {
      const r = await fn();
      setMessage(r.ok ? { ok: true, text: done } : { ok: false, text: r.error });
    });
  }

  async function copy() {
    const text = lead.linkedinUrl ? `${lead.note}\n\n${lead.linkedinUrl}` : lead.note;
    try {
      await navigator.clipboard.writeText(text);
      setMessage({ ok: true, text: lead.linkedinUrl ? "Copied the note and the profile link" : "Copied the note (no profile link on file)" });
    } catch {
      setMessage({ ok: false, text: "The browser blocked clipboard access; select the note and copy it yourself" });
    }
  }

  const len = note.trim().length;
  return (
    <article className="panel" data-testid="lead-card" data-hydrated={hydrated ? "true" : "false"} aria-label={`${lead.contactName}, ${lead.company}`}>
      <div className="lead-head">
        <div>
          <h2>
            {lead.contactName} <span className="meta">· {lead.role || "role unknown"}</span>
          </h2>
          <div className="meta">
            {lead.company} · {lead.country}
            {lead.companySize !== null ? ` · ${lead.companySize} people` : ""}
            {lead.linkedinUrl ? (
              <>
                {" · "}
                <a href={lead.linkedinUrl} target="_blank" rel="noopener noreferrer">
                  profile
                </a>
              </>
            ) : null}
          </div>
        </div>
        <div>
          <span className={`status status-${lead.status}`} data-testid="lead-status">
            {lead.status}
          </span>{" "}
          <span className="score" title="ICP score out of 100">
            ICP {lead.score}/100
          </span>
        </div>
      </div>

      <ul className="reasons" aria-label="Why this score">
        {lead.scoreReasons.map((r) => (
          <li key={r.rule}>
            <span className="pts">
              +{r.points}/{r.max}
            </span>{" "}
            {r.detail}
          </li>
        ))}
      </ul>

      {lead.exclusionReason ? <p className="error">{lead.exclusionReason}</p> : null}

      <label htmlFor={`note-${lead.id}`} className="meta">
        Connection note
      </label>
      <textarea
        id={`note-${lead.id}`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        readOnly={!editable}
        maxLength={NOTE_MAX}
      />
      <div className={`count${len > NOTE_FREE_ACCOUNT_MAX ? " over" : ""}`}>
        {len}/{NOTE_MAX}
        {len > NOTE_FREE_ACCOUNT_MAX ? ` · over ${NOTE_FREE_ACCOUNT_MAX}, which some free LinkedIn accounts cap notes at` : ""}
      </div>

      <div className="actions">
        {editable && dirty ? (
          <button onClick={() => act(() => saveNote(lead.id, note), "Note saved")} disabled={pending}>
            Save note
          </button>
        ) : null}
        {lead.status === "pending" || lead.status === "rejected" ? (
          <button className="primary" onClick={() => act(() => approveLead(lead.id), "Approved")} disabled={pending || dirty}>
            Approve
          </button>
        ) : null}
        {lead.status === "pending" || lead.status === "approved" ? (
          <button onClick={() => act(() => rejectLead(lead.id), "Rejected")} disabled={pending}>
            Reject
          </button>
        ) : null}
        {lead.status === "approved" ? (
          <>
            <button onClick={copy} disabled={pending || dirty}>
              Copy note + profile link
            </button>
            <button className="primary" onClick={() => act(() => markSentByHand(lead.id), "Marked sent")} disabled={pending || dirty}>
              Mark sent by hand
            </button>
          </>
        ) : null}
      </div>
      {dirty && editable ? <p className="meta">Save the note before approving or copying.</p> : null}
      {lead.approvedAt ? <p className="meta">Approved {fmt(lead.approvedAt)}</p> : null}
      {lead.sentAt ? (
        <p className="meta" data-testid="sent-at">
          Sent by hand {fmt(lead.sentAt)}
        </p>
      ) : null}
      {message ? (
        <p className={message.ok ? "ok" : "error"} role="status">
          {message.text}
        </p>
      ) : null}
    </article>
  );
}
