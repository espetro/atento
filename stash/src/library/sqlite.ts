import { DatabaseSync } from "node:sqlite";
import * as v from "valibot";
import { ItemId, Revision, Timestamp, WebUrl } from "../domain/item.ts";
import type { Item, Save } from "../domain/item.ts";
import type { ChangePage, Library, SaveOutcome } from "../domain/library.ts";
import { changesSince, findItem, insertItem } from "./queries.ts";
import { migrate } from "./schema.ts";

const StoredItem = v.object({
  id: ItemId,
  url: WebUrl,
  saved_at: Timestamp,
  received_at: v.number(),
  revision: Revision,
});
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
    const inserted = insertItem(this.#db, {
      id: save.id,
      url: save.url,
      savedAt: save.savedAt,
      receivedAt,
    });
    const known = findItem(this.#db, { id: save.id });
    if (known === null) throw new Error("A save disappeared as it was stored.");
    const revision = v.parse(Revision, known.revision);
    if (inserted === 1) return { kind: "stored", revision };
    return known.url === save.url ? { kind: "duplicate", revision } : { kind: "conflict" };
  }

  changesSince(revision: Revision, limit: number): ChangePage {
    const rows = changesSince(this.#db, { revision, limit: limit + 1 });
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
