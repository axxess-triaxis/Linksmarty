import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Exclusion, Lead, LeadStatus, ScoreReason } from "../types";
import { exclusionKey } from "../exclusions";
import { companyKey, domainFromEmail, domainKey, emailKey, linkedinKey, nameKey } from "../normalize";
import { ConflictError, ExcludedLeadError, NotFoundError, type Store } from "./types";

/**
 * Local SQLite store using Node's built-in node:sqlite (Node 22.13+).
 * The exclusion guard is a database trigger, so it
 * holds even for writes that bypass the service layer.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  company TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL,
  consent_basis TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  segment TEXT NOT NULL DEFAULT '',
  company_size INTEGER,
  domain TEXT NOT NULL DEFAULT '',
  linkedin_url TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL,
  score_reasons TEXT NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','sent','excluded')),
  exclusion_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  approved_at TEXT,
  sent_at TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  company_key TEXT NOT NULL,
  name_key TEXT NOT NULL,
  email_key TEXT NOT NULL,
  linkedin_key TEXT NOT NULL,
  domain_key TEXT NOT NULL,
  email_domain_key TEXT NOT NULL,
  CHECK (status <> 'sent' OR sent_at IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS exclusions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('company','domain','person')),
  value TEXT NOT NULL,
  key TEXT NOT NULL CHECK (key <> ''),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
`;

const MATCH = (t: string) => `EXISTS (
  SELECT 1 FROM exclusions e WHERE
    (e.kind = 'company' AND ${t}.company_key <> '' AND e.key = ${t}.company_key)
    OR (e.kind = 'domain' AND (
      (${t}.domain_key <> '' AND (${t}.domain_key = e.key OR substr(${t}.domain_key, -length(e.key) - 1) = '.' || e.key))
      OR (${t}.email_domain_key <> '' AND (${t}.email_domain_key = e.key OR substr(${t}.email_domain_key, -length(e.key) - 1) = '.' || e.key))))
    OR (e.kind = 'person' AND e.key IN (${t}.name_key, ${t}.email_key, ${t}.linkedin_key))
)`;

const TRIGGERS = `
CREATE TRIGGER IF NOT EXISTS leads_exclusion_guard_update
BEFORE UPDATE ON leads
WHEN NEW.status IN ('approved','sent') AND ${MATCH("NEW")}
BEGIN SELECT RAISE(ABORT, 'excluded_lead'); END;
CREATE TRIGGER IF NOT EXISTS leads_exclusion_guard_insert
BEFORE INSERT ON leads
WHEN NEW.status IN ('approved','sent') AND ${MATCH("NEW")}
BEGIN SELECT RAISE(ABORT, 'excluded_lead'); END;
`;

const COLUMNS: [keyof Lead, string][] = [
  ["id", "id"],
  ["company", "company"],
  ["contactName", "contact_name"],
  ["email", "email"],
  ["phone", "phone"],
  ["country", "country"],
  ["consentBasis", "consent_basis"],
  ["source", "source"],
  ["role", "role"],
  ["segment", "segment"],
  ["companySize", "company_size"],
  ["domain", "domain"],
  ["linkedinUrl", "linkedin_url"],
  ["score", "score"],
  ["scoreReasons", "score_reasons"],
  ["note", "note"],
  ["status", "status"],
  ["exclusionReason", "exclusion_reason"],
  ["createdAt", "created_at"],
  ["updatedAt", "updated_at"],
  ["approvedAt", "approved_at"],
  ["sentAt", "sent_at"],
  ["version", "version"],
];

type Row = Record<string, string | number | null>;

function toRow(l: Lead): Row {
  const row: Row = {};
  for (const [k, col] of COLUMNS) {
    const v = l[k];
    row[col] = k === "scoreReasons" ? JSON.stringify(v) : (v as string | number | null);
  }
  row.company_key = companyKey(l.company);
  row.name_key = nameKey(l.contactName);
  row.email_key = emailKey(l.email);
  row.linkedin_key = linkedinKey(l.linkedinUrl);
  row.domain_key = domainKey(l.domain);
  row.email_domain_key = domainFromEmail(l.email);
  return row;
}

function fromRow(row: Row): Lead {
  const l = {} as Record<string, unknown>;
  for (const [k, col] of COLUMNS) l[k] = row[col];
  l.scoreReasons = JSON.parse(row.score_reasons as string) as ScoreReason[];
  l.status = row.status as LeadStatus;
  return l as unknown as Lead;
}

function rethrow(err: unknown): never {
  if (err instanceof Error && err.message.includes("excluded_lead")) throw new ExcludedLeadError();
  throw err;
}

export class SqliteStore implements Store {
  private db: DatabaseSync;

  constructor(path = ":memory:") {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec(SCHEMA);
    // Databases created before the version column existed.
    const cols = this.db.prepare("PRAGMA table_info(leads)").all() as { name: string }[];
    if (!cols.some((c) => c.name === "version")) {
      this.db.exec("ALTER TABLE leads ADD COLUMN version INTEGER NOT NULL DEFAULT 0");
    }
    this.db.exec(TRIGGERS);
  }

  async listLeads(): Promise<Lead[]> {
    return (this.db.prepare("SELECT * FROM leads ORDER BY created_at, rowid").all() as Row[]).map(fromRow);
  }

  async getLead(id: string): Promise<Lead | null> {
    const row = this.db.prepare("SELECT * FROM leads WHERE id = ?").get(id) as Row | undefined;
    return row ? fromRow(row) : null;
  }

  async insertLeads(leads: Lead[]): Promise<void> {
    if (!leads.length) return;
    const cols = Object.keys(toRow(leads[0]));
    const stmt = this.db.prepare(
      `INSERT INTO leads (${cols.join(",")}) VALUES (${cols.map((c) => "@" + c).join(",")})`,
    );
    this.db.exec("BEGIN");
    try {
      for (const l of leads) stmt.run(toRow(l));
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      rethrow(err);
    }
  }

  async updateLead(id: string, patch: Partial<Omit<Lead, "id" | "version">>, expectVersion?: number): Promise<Lead> {
    // Read and write with no await in between: node:sqlite is synchronous, so
    // nothing else can run in this process between the two statements.
    const row0 = this.db.prepare("SELECT * FROM leads WHERE id = ?").get(id) as Row | undefined;
    if (!row0) throw new NotFoundError("Lead");
    const current = fromRow(row0);
    if (expectVersion !== undefined && current.version !== expectVersion) throw new ConflictError();
    const row = toRow({ ...current, ...patch, id, version: current.version + 1 });
    const cols = Object.keys(row).filter((c) => c !== "id");
    // The version condition also guards against another process writing in between.
    const where = "WHERE id = @id AND version = @expected_version";
    let changes = 0;
    try {
      changes = Number(
        this.db
          .prepare(`UPDATE leads SET ${cols.map((c) => `${c} = @${c}`).join(", ")} ${where}`)
          .run({ ...row, expected_version: current.version }).changes,
      );
    } catch (err) {
      rethrow(err);
    }
    if (changes !== 1) throw new ConflictError();
    return fromRow(this.db.prepare("SELECT * FROM leads WHERE id = ?").get(id) as Row);
  }

  async listExclusions(): Promise<Exclusion[]> {
    const rows = this.db
      .prepare("SELECT id, kind, value, note, created_at FROM exclusions ORDER BY created_at, rowid")
      .all() as Row[];
    return rows.map((r) => ({
      id: r.id as string,
      kind: r.kind as Exclusion["kind"],
      value: r.value as string,
      note: r.note as string,
      createdAt: r.created_at as string,
    }));
  }

  async addExclusion(e: Exclusion): Promise<void> {
    this.db
      .prepare("INSERT INTO exclusions (id, kind, value, key, note, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(e.id, e.kind, e.value, exclusionKey(e.kind, e.value), e.note, e.createdAt);
  }

  async removeExclusion(id: string): Promise<void> {
    this.db.prepare("DELETE FROM exclusions WHERE id = ?").run(id);
  }
}
