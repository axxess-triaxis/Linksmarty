"use server";

import { revalidatePath } from "next/cache";
import { csvTooLarge, MAX_CSV_BYTES } from "@/lib/csv";
import { LeadService, TransitionError, type ImportReport } from "@/lib/service";
import { getStore } from "@/lib/store";
import { ConflictError, ExcludedLeadError, NotFoundError } from "@/lib/store/types";

/*
 * Server actions. Linksmarty is a local single-founder tool with no login in
 * v1, so these must not be exposed on a public host (see README).
 * None of these contact LinkedIn or anyone else.
 */

export type ActionResult = { ok: true } | { ok: false; error: string };

async function service() {
  return new LeadService(await getStore());
}

async function run(fn: () => Promise<unknown>): Promise<ActionResult> {
  try {
    await fn();
    return { ok: true };
  } catch (err) {
    if (
      err instanceof ExcludedLeadError ||
      err instanceof TransitionError ||
      err instanceof NotFoundError ||
      err instanceof ConflictError
    ) {
      return { ok: false, error: err.message };
    }
    throw err;
  } finally {
    revalidatePath("/", "layout");
  }
}

export async function approveLead(id: string, version: number) {
  return run(async () => (await service()).approve(id, version));
}

export async function rejectLead(id: string) {
  return run(async () => (await service()).reject(id));
}

export async function saveNote(id: string, note: string, version: number) {
  return run(async () => (await service()).editNote(id, note, version));
}

export async function markSentByHand(id: string) {
  return run(async () => (await service()).markSent(id));
}

export type ImportState = { report: ImportReport | null; error: string | null };


export async function importLeads(_prev: ImportState, form: FormData): Promise<ImportState> {
  let text = String(form.get("csvText") ?? "");
  const file = form.get("csvFile");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_CSV_BYTES) return { report: null, error: "The file is over 2 MB; split it into smaller files" };
    text = await file.text();
  }
  if (csvTooLarge(text)) return { report: null, error: "The CSV is over 2 MB; split it into smaller files" };
  if (!text.trim()) return { report: null, error: "Choose a CSV file or paste CSV text" };
  const report = await (await service()).importCsv(text);
  revalidatePath("/", "layout");
  return { report, error: null };
}

export type ExclusionState = { message: string | null; error: string | null };

export async function addExclusion(_prev: ExclusionState, form: FormData): Promise<ExclusionState> {
  try {
    const { exclusion, newlyExcluded } = await (await service()).addExclusion(
      String(form.get("kind") ?? ""),
      String(form.get("value") ?? ""),
      String(form.get("note") ?? ""),
    );
    revalidatePath("/", "layout");
    return {
      message: `Excluded ${exclusion.kind} "${exclusion.value}".${newlyExcluded ? ` ${newlyExcluded} lead(s) in the queue moved to excluded.` : ""}`,
      error: null,
    };
  } catch (err) {
    if (err instanceof TransitionError) return { message: null, error: err.message };
    if (err instanceof ConflictError) {
      // The exclusion is saved; a lead kept changing during the sweep. Refresh
      // so the queue shows the current state; approval re-checks exclusions anyway.
      revalidatePath("/", "layout");
      return {
        message: null,
        error: "The exclusion was saved, but a matching lead kept changing in another tab. Add the same exclusion again to finish moving matching leads.",
      };
    }
    throw err;
  }
}

export async function removeExclusion(id: string) {
  await (await service()).removeExclusion(id);
  revalidatePath("/", "layout");
}
