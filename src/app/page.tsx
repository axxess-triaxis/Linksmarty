import Link from "next/link";
import { connection } from "next/server";
import { LeadService } from "@/lib/service";
import { getStore } from "@/lib/store";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/types";
import { LeadCard } from "./lead-card";

const LABELS: Record<LeadStatus, string> = {
  pending: "To review",
  approved: "Approved, not sent",
  sent: "Sent by hand",
  rejected: "Rejected",
  excluded: "Excluded",
};

export default async function QueuePage({ searchParams }: PageProps<"/">) {
  await connection();
  const sp = await searchParams;
  const status: LeadStatus = (LEAD_STATUSES as readonly string[]).includes(String(sp.status))
    ? (sp.status as LeadStatus)
    : "pending";
  const leads = await new LeadService(await getStore()).listLeads();
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, leads.filter((l) => l.status === s).length]));
  const shown = leads.filter((l) => l.status === status);

  return (
    <>
      <h1>Approval queue</h1>
      <nav className="tabs" aria-label="Lead status">
        {LEAD_STATUSES.map((s) => (
          <Link key={s} href={`/?status=${s}`} aria-current={s === status ? "page" : undefined}>
            {LABELS[s]} ({counts[s]})
          </Link>
        ))}
      </nav>
      {shown.length === 0 ? (
        <p className="panel">
          No leads here.{" "}
          {leads.length === 0 ? (
            <>
              Start by <Link href="/import">importing a CSV</Link>.
            </>
          ) : null}
        </p>
      ) : (
        shown.map((lead) => <LeadCard key={lead.id} lead={lead} />)
      )}
    </>
  );
}
