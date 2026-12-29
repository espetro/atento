import { DatabaseSync } from "node:sqlite";
import * as v from "valibot";
import { ItemId, Revision, Timestamp, WebUrl } from "../domain/item.ts";
import type { Item, Save } from "../domain/item.ts";
import type { ChangePage, Library, SaveOutcome } from "../domain/library.ts";

/** Append only. A released migration is never edited; its position is its version. */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE items (
     id TEXT PRIMARY KEY,
     url TEXT NOT NULL,
     saved_at TEXT NOT NULL,
     received_at INTEGER NOT NULL,
     revision INTEGER NOT NULL UNIQUE
   ) STRICT`,
];

const StoredItem = v.object({
  id: ItemId,
  url: WebUrl,
  saved_at: Timestamp,
  received_at: v.number(),
  revision: Revision,
});
const Known = v.object({ url: v.string(), revision: Revision });
const Version = v.object({ user_version: v.number() });

const migrate = (db: DatabaseSync): void => {
  const version = v.parse(Version, db.prepare("PRAGMA user_version").get()).user_version;
  if (version > MIGRATIONS.length) {
    throw new Error(`The library is at version ${version}, newer than this hub understands.`);
  }
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.exec(`BEGIN IMMEDIATE; ${MIGRATIONS[i] ?? ""}; PRAGMA user_version = ${i + 1}; COMMIT`);
  }
};

const toItem = (row: unknown): Item => {
  const stored = v.parse(StoredItem, row);
  return {
    id: stored.id,
    url: stored.url,
    savedAt: stored.saved_at,
    receivedAt: stored.received_at,
    revision: stored.revision,
  };
};

export class SqliteLibrary implements Library {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    // FULL: a confirmed save is on disk. The phone deletes its copy on our word.
    this.#db.exec("PRAGMA journal_mode = WAL");
    this.#db.exec("PRAGMA synchronous = FULL");
    this.#db.exec("PRAGMA busy_timeout = 5000");
    migrate(this.#db);
  }

  save(save: Save, receivedAt: number): SaveOutcome {
    // One statement, so it is atomic even if another process has the file open.
    const inserted = this.#db
      .prepare(
        `INSERT INTO items (id, url, saved_at, received_at, revision)
         VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(revision), 0) + 1 FROM items))
         ON CONFLICT (id) DO NOTHING`,
      )
      .run(save.id, save.url, save.savedAt, receivedAt);
    const known = v.parse(
      Known,
      this.#db.prepare("SELECT url, revision FROM items WHERE id = ?").get(save.id),
    );
    if (Number(inserted.changes) === 1) return { kind: "stored", revision: known.revision };
    if (known.url === save.url) return { kind: "duplicate", revision: known.revision };
    return { kind: "conflict" };
  }

  changesSince(revision: Revision, limit: number): ChangePage {
    const rows = this.#db
      .prepare(
        `SELECT id, url, saved_at, received_at, revision FROM items
         WHERE revision > ? ORDER BY revision LIMIT ?`,
      )
      .all(revision, limit + 1);
    const items: Item[] = [];
    for (const row of rows.slice(0, limit)) items.push(toItem(row));
    let next = revision;
    for (const item of items) next = item.revision;
    return { items, next, more: rows.length > limit };
  }

  [Symbol.dispose](): void {
    this.#db.close();
  }
}
