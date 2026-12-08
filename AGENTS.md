<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Repository guide

## Purpose

Linksmarty is LinkedIn lead research and founder-approved social reach for AXXESS TRIaxis (Next.js, Firebase). It never scrapes LinkedIn and never sends anything on its own.

## Repository map

- `src/`: Next.js app
- `tests/`: Vitest unit tests (Firestore tests run against the emulator)
- `e2e/`: Playwright tests
- `firestore.rules`, `firebase.json`: Firestore security rules and emulator config
- `render.yaml`: deploy

## Commands

```bash
pnpm install
pnpm run typecheck
pnpm run lint
pnpm run test
pnpm run test:firestore   # needs the Firebase emulator
pnpm run e2e
```

## CI

CI runs on pull requests via `.github/workflows/`.

## Rules

- Linksmarty never opens, reads or downloads LinkedIn pages; leads come only from CSVs the founder researched.
- Linksmarty never sends messages, connection requests or posts; every outreach is drafted for founder approval.
- Changes to `firestore.rules` need a test in the Firestore emulator suite. `pnpm run test:firestore` only runs `tests/unit/service.test.ts`, so put rules tests there or add their file to that script.
- Never commit secrets, tokens or `.env` files; document new variables by name only.
- Keep changes small and focused; match the style of the surrounding code.

## Further reading

- `README.md`: the rules in plain words
