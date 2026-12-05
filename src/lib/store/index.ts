import { join } from "node:path";
import type { Store } from "./types";

/**
 * LINKSMARTY_STORE picks the store:
 *   sqlite (default)  local file at LINKSMARTY_DB_PATH (default .data/linksmarty.db)
 *   memory            nothing kept; the Playwright tests use it for a clean start
 *   firestore         Firebase Firestore via the Admin SDK (see firestore.ts for credentials)
 * Stores are loaded lazily so firebase-admin is only imported when used.
 */
const g = globalThis as unknown as { __linksmartyStore?: Promise<Store> };

async function create(): Promise<Store> {
  const kind = process.env.LINKSMARTY_STORE ?? "sqlite";
  switch (kind) {
    case "memory": {
      const { MemoryStore } = await import("./memory");
      return new MemoryStore();
    }
    case "firestore": {
      const { FirestoreStore } = await import("./firestore");
      return new FirestoreStore();
    }
    case "sqlite": {
      const { SqliteStore } = await import("./sqlite");
      return new SqliteStore(process.env.LINKSMARTY_DB_PATH ?? join(process.cwd(), ".data", "linksmarty.db"));
    }
    default:
      throw new Error(`Unknown LINKSMARTY_STORE "${kind}": use sqlite, memory or firestore`);
  }
}

export function getStore(): Promise<Store> {
  g.__linksmartyStore ??= create();
  return g.__linksmartyStore;
}
