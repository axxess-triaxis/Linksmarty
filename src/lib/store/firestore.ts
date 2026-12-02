import { cert, getApp, getApps, initializeApp, applicationDefault, type App } from "firebase-admin/app";
import { getFirestore, type Firestore, type Transaction } from "firebase-admin/firestore";
import type { Exclusion, Lead } from "../types";
import { exclusionKey, findExclusion } from "../exclusions";
import { companyKey, domainFromEmail, domainKey, emailKey, linkedinKey, nameKey } from "../normalize";
import { ConflictError, ExcludedLeadError, NotFoundError, type Store } from "./types";

/**
 * Firestore store (server only, Admin SDK). Selected with LINKSMARTY_STORE=firestore.
 *
 * Collections (names get an optional prefix, used by tests):
 *   leads/{id}       a Lead, plus normalised keys under `keys`
 *   exclusions/{id}  { kind, value, key, note, createdAt }
 *
 * Firestore has no triggers, so the exclusion guard runs inside a
 * transaction: every write that would make a lead "approved" or "sent" reads
 * the exclusion list in the same transaction and aborts on a match.
 *
 * Credentials come only from the environment:
 *   FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY, or
 *   GOOGLE_APPLICATION_CREDENTIALS (a service-account file path), or
 *   FIRESTORE_EMULATOR_HOST for the local emulator (no credentials).
 */

const APP_NAME = "linksmarty";
const GUARDED = new Set(["approved", "sent"]);

function app(): App {
  if (getApps().some((a) => a.name === APP_NAME)) return getApp(APP_NAME);
  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.GCLOUD_PROJECT;
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    return initializeApp({ projectId: projectId ?? "demo-linksmarty" }, APP_NAME);
  }
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  const credential =
    projectId && clientEmail && privateKey ? cert({ projectId, clientEmail, privateKey }) : applicationDefault();
  return initializeApp({ projectId, credential }, APP_NAME);
}

function keys(l: Lead) {
  return {
    company: companyKey(l.company),
    name: nameKey(l.contactName),
    email: emailKey(l.email),
    linkedin: linkedinKey(l.linkedinUrl),
    domain: domainKey(l.domain),
    emailDomain: domainFromEmail(l.email),
  };
}

function toDoc(l: Lead) {
  return { ...l, keys: keys(l) };
}

function fromDoc(data: FirebaseFirestore.DocumentData): Lead {
  const { keys: _keys, ...lead } = data; // eslint-disable-line @typescript-eslint/no-unused-vars
  // Documents written before the version field existed start at 0.
  return { ...lead, version: typeof lead.version === "number" ? lead.version : 0 } as Lead;
}

export class FirestoreStore implements Store {
  private db: Firestore;

  constructor(private readonly prefix = process.env.LINKSMARTY_FIRESTORE_PREFIX ?? "") {
    this.db = getFirestore(app());
    try {
      this.db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // settings() may only be called once per instance; later stores reuse it.
    }
  }

  private get leads() {
    return this.db.collection(`${this.prefix}leads`);
  }

  private get exclusions() {
    return this.db.collection(`${this.prefix}exclusions`);
  }

  private async exclusionsIn(tx: Transaction): Promise<Exclusion[]> {
    const snap = await tx.get(this.exclusions);
    return snap.docs.map((d) => d.data() as Exclusion);
  }

  async listLeads(): Promise<Lead[]> {
    const snap = await this.leads.orderBy("createdAt").get();
    return snap.docs.map((d) => fromDoc(d.data()));
  }

  async getLead(id: string): Promise<Lead | null> {
    const doc = await this.leads.doc(id).get();
    return doc.exists ? fromDoc(doc.data()!) : null;
  }

  async insertLeads(leads: Lead[]): Promise<void> {
    if (!leads.length) return;
    // Firestore transactions allow 500 writes; import in chunks.
    for (let i = 0; i < leads.length; i += 400) {
      const chunk = leads.slice(i, i + 400);
      await this.db.runTransaction(async (tx) => {
        const exclusions = chunk.some((l) => GUARDED.has(l.status)) ? await this.exclusionsIn(tx) : [];
        for (const l of chunk) {
          if (GUARDED.has(l.status) && findExclusion(l, exclusions)) throw new ExcludedLeadError();
        }
        for (const l of chunk) tx.create(this.leads.doc(l.id), toDoc(l));
      });
    }
  }

  async updateLead(id: string, patch: Partial<Omit<Lead, "id" | "version">>, expectVersion?: number): Promise<Lead> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.leads.doc(id);
      const doc = await tx.get(ref);
      if (!doc.exists) throw new NotFoundError("Lead");
      const current = fromDoc(doc.data()!);
      if (expectVersion !== undefined && current.version !== expectVersion) throw new ConflictError();
      const next: Lead = { ...current, ...patch, id, version: current.version + 1 };
      if (GUARDED.has(next.status) && findExclusion(next, await this.exclusionsIn(tx))) {
        throw new ExcludedLeadError();
      }
      tx.set(ref, toDoc(next));
      return next;
    });
  }

  async listExclusions(): Promise<Exclusion[]> {
    const snap = await this.exclusions.orderBy("createdAt").get();
    return snap.docs.map((d) => {
      const { id, kind, value, note, createdAt } = d.data() as Exclusion;
      return { id, kind, value, note, createdAt };
    });
  }

  async addExclusion(e: Exclusion): Promise<void> {
    await this.exclusions.doc(e.id).create({ ...e, key: exclusionKey(e.kind, e.value) });
  }

  async removeExclusion(id: string): Promise<void> {
    await this.exclusions.doc(id).delete();
  }
}
