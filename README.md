# Linksmarty

LinkedIn lead research and founder-approved social reach for AXXESS TRIaxis. No scraping and no automated LinkedIn messages.

## The rule, in plain words

- **Linksmarty never scrapes LinkedIn.** It never opens, reads or downloads LinkedIn pages. You bring leads you researched yourself, as a CSV.
- **Linksmarty never sends anything.** It does not call LinkedIn, does not connect, does not message, and has no LinkedIn login. It drafts a note; you approve it, copy it, and send it yourself, by hand, on LinkedIn. Then you tick "Mark sent by hand".
- **Your own network is off limits.** Put companies, domains and people you know on the exclusion list. Matching rows are skipped at import, and every lead is checked again before it can be approved or marked sent. The database refuses to approve an excluded lead even if the app's own check is bypassed.

## What it does

1. **Import** a CSV of leads (`/import`). It reads the AXXESS template header
   (`company,contact_name,email,phone,country,consent_basis,source`, from `gtm/leads_template.csv` in the AXXESS repo)
   plus optional research columns `role`, `segment`, `company_size`, `domain`, `linkedin_url`.
   Each bad row is listed with its line number and what is wrong. Duplicates and excluded rows are skipped and listed.
2. **Score** each lead 0 to 100 against the AXXESS ICP, with the reason for every rule shown next to the score:
   - Segment, 30: real estate brokerage or private clinic (from `segment`, or guessed from the company name)
   - Country, 20: India (IN) or the UAE (AE)
   - Role, 30: decision maker (founder, owner, CEO, director, partner) 30; manager 15; other 5
   - Company size, 20: 10 to 200 people 20; under 10 or 201 to 1,000 10; larger 0
3. **Draft** a connection note per lead from a segment template (300 characters max, LinkedIn's limit). The drafter is pluggable (`NoteDrafter` in `src/lib/drafter.ts`); there is no LLM in v1.
4. **Approval queue** (`/`): approve, edit the note (an edited approved note goes back for approval), reject, copy the note plus the profile link to the clipboard, and mark it "sent by hand", which records the time.
5. **Exclusion list** (`/exclusions`): companies (ignoring case and suffixes like Pvt Ltd, LLC, DMCC), domains (and their subdomains), and people (by full name, email or LinkedIn profile link).

## Run it

Needs Node 24 (Node 22.13 or later works; it uses the built-in `node:sqlite`) and pnpm 10.

```sh
pnpm install
pnpm dev
```

Open http://localhost:3000. Data is kept in `.data/linksmarty.db` (SQLite, git-ignored).
Set `LINKSMARTY_STORE=memory` to keep nothing on disk, or `LINKSMARTY_DB_PATH` to use another file.

Linksmarty has **no user accounts** in v1. Locally it needs no login; on a host, turn on Basic auth (see Deploy).

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test          # Vitest unit tests (CSV, exclusions, scoring, drafter, auth, service on SQLite and memory)
pnpm test:firestore # the service and store contract tests on the Firestore emulator (Java 21)
node scripts/sync-suite-kit.mjs --check   # the vendored suite kit is unedited and at the pinned tag
pnpm build
pnpm exec playwright install chromium   # once
pnpm e2e           # Playwright: exclusion, import, approve, copy, mark sent; uses the build and an in-memory store
```

GitHub Actions runs all of these on every pull request (`.github/workflows/ci.yml`).

`next.config.ts` refuses to build when a `NEXT_PUBLIC_*` variable holds a secret-shaped value (the AXXESS Suite kit's
`findPublicSecrets`), since those values are inlined into the browser bundle.

## Storage

All storage goes through the `Store` interface (`src/lib/store/types.ts`). `LINKSMARTY_STORE` picks one:

| Value | Store | Use |
|---|---|---|
| `sqlite` (default) | `SqliteStore`, file at `LINKSMARTY_DB_PATH` (default `.data/linksmarty.db`) | local dev |
| `memory` | `MemoryStore` | tests, Playwright |
| `firestore` | `FirestoreStore` (Firebase Admin SDK, server only) | hosted deploy on Render |

Every store refuses to put an excluded lead into "approved" or "sent", even when the service-layer check is bypassed
(SQLite with a trigger; memory and Firestore in code, Firestore inside a transaction).

### Firestore layout

```
leads/{leadId}            one Lead: company, contactName, email, phone, country, consentBasis, source,
                          role, segment, companySize, domain, linkedinUrl, score, scoreReasons[],
                          note, status, exclusionReason, createdAt, updatedAt, approvedAt, sentAt,
                          keys { company, name, email, linkedin, domain, emailDomain }   (normalised, for matching)
exclusions/{exclusionId}  kind (company | domain | person), value, key (normalised), note, createdAt
```

`firestore.rules` denies all client access: only the server, through the Admin SDK, reads and writes.
Credentials come only from the environment, never from the repo: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`,
`FIREBASE_PRIVATE_KEY`, or `GOOGLE_APPLICATION_CREDENTIALS` (a service-account file path).
`pnpm test:firestore` runs the same store contract tests against the Firestore emulator (needs Java 21;
project `demo-linksmarty`, so no Firebase account is used). CI runs it in its own job.

## Deploy (not done yet)

`render.yaml` describes one Render web service (build `pnpm install --frozen-lockfile && pnpm build`, start `pnpm start`)
using the Firestore store. It lists the env var names only; values are set in the Render dashboard.
Because there are no user accounts in v1, it sets `LINKSMARTY_REQUIRE_AUTH=true`: every page then needs HTTP Basic auth
(`LINKSMARTY_BASIC_AUTH_USER`, `LINKSMARTY_BASIC_AUTH_PASSWORD` of 12+ characters), and the app refuses to serve if
they are missing. `/api/health` is open for Render's health check.

**No Render service or Firebase project exists.** Creating either needs the founder's yes.

## Current behaviour the founder may want to change

These are deliberate v1 behaviours, documented rather than decided here:

1. **Removing an exclusion does not bring leads back.** A lead moved to "excluded" stays excluded. Re-importing the same row
   does not restore it either: the import treats it as a duplicate of the stored excluded lead and skips it.
   Changing the email or LinkedIn URL is not enough either, because a lead is also matched on company plus contact name,
   so today there is no way back from inside the app.
   Options: let re-import replace an excluded lead whose exclusion is gone, or add a "restore" button.
2. **Firestore imports over 400 new rows are not all-or-nothing.** Firestore transactions are capped at 500 writes, so the
   Firestore store saves an import in transactions of 400. If a later transaction fails, the earlier ones stay saved and the
   import shows an error instead of a report. Importing the same file again skips the saved rows as duplicates and adds the
   rest. The SQLite store saves an import in one transaction. Options: cap Firestore imports at 400 rows, or delete the
   saved chunks when a later one fails.

## Layout

```
src/lib/csv.ts          CSV parsing and per-row validation
src/lib/exclusions.ts   exclusion matching
src/lib/icp.ts          ICP score and reasons
src/lib/drafter.ts      connection-note templates
src/lib/service.ts      business rules (import, approve, reject, edit, mark sent, exclusions)
src/lib/store/          storage interface and implementations
src/lib/suite-kit/      vendored from the AXXESS Suite kit (scripts/sync-suite-kit.mjs); do not edit
src/app/                Next.js pages and server actions
tests/unit/             Vitest
e2e/                    Playwright
firestore.rules         deny-all client rules for Firestore
render.yaml             Render Blueprint (not applied anywhere yet)
```
