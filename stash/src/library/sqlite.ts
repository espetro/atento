import { DatabaseSync } from "node:sqlite";
import * as v from "valibot";
import { isGone, ItemId, Revision, State, Timestamp, WebUrl } from "../domain/item.ts";
import type { Edit, Item, Preview, Save } from "../domain/item.ts";
import type { ChangePage, Hit, Library, LogEvent, Note, SaveOutcome } from "../domain/library.ts";
import {
  changesSince,
  eventsSince,
  findItem,
  getItem,
  insertEvent,
  insertItem,
  markShown,
  reviewItems,
  searchItems,
  setPageText,
  setPreview,
  updateItem,
} from "./queries.ts";
import type { EventsSinceRow } from "./queries.ts";
import { migrate } from "./schema.ts";

const StoredItem = v.object({
  id: ItemId,
  url: WebUrl,
  saved_at: Timestamp,
  received_at: v.number(),
  revision: Revision,
  state: State,
  title: v.string(),
  note: v.string(),
  tags: v.string(),
  page_title: v.string(),
  page_description: v.string(),
  frames: v.number(),
  shots: v.number(),
  unpacked_at: v.number(),
  decided_at: v.number(),
  later_until: v.number(),
  gone: v.number(),
});
const Source = v.picklist(["library", "hub", "page"]);
const toEvent = ({ item_id, source, ...rest }: EventsSinceRow): LogEvent => ({
  ...rest,
  source: v.parse(Source, source),
  itemId: item_id,
});

const toItem = (row: unknown): Item => {
  const stored = v.parse(StoredItem, row);
  return {
    id: stored.id,
    url: stored.url,
    savedAt: stored.saved_at,
    receivedAt: stored.received_at,
    revision: stored.revision,
    state: stored.state,
    title: stored.title,
    note: stored.note,
    tags: stored.tags,
    pageTitle: stored.page_title,
    pageDescription: stored.page_description,
    frames: stored.frames === 1,
    shots: stored.shots,
    unpackedAt: stored.unpacked_at,
    decidedAt: stored.decided_at,
    laterUntil: stored.later_until,
    gone: stored.gone === 1,
  };
};

/** Words as FTS5 prefix phrases, so that nothing typed is read as query syntax. */
const toQuery = (words: string): string =>
  words
    .split(/\s+/)
    .filter((word) => word !== "")
    .map((word) => `"${word.replaceAll('"', '""')}"*`)
    .join(" ");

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

  find(id: ItemId): Item | null {
    const row = getItem(this.#db, { id });
    return row === null ? null : toItem(row);
  }

  forReview(since: number): readonly Item[] {
    return reviewItems(this.#db, { since }).map(toItem);
  }

  edit(edit: Edit, at: number): Item | null {
    const before = this.find(edit.id);
    if (before === null) return null;
    const next = {
      id: edit.id,
      state: edit.state ?? before.state,
      title: edit.title ?? before.title,
      note: edit.note ?? before.note,
      tags: edit.tags ?? before.tags,
      laterUntil: edit.laterUntil ?? before.laterUntil,
    };
    const same =
      next.state === before.state &&
      next.title === before.title &&
      next.note === before.note &&
      next.tags === before.tags &&
      next.laterUntil === before.laterUntil;
    if (same) return before;
    // Deciding, or changing one's mind, dates the decision. Putting it back undated takes it off the day.
    const moved = next.state !== before.state || next.laterUntil !== before.laterUntil;
    const undecided = next.state === "inbox" && next.laterUntil <= at;
    const decidedAt = moved ? (undecided ? 0 : at) : before.decidedAt;
    updateItem(this.#db, { ...next, decidedAt });
    return this.find(edit.id);
  }

  unpacked(preview: Preview, at: number): boolean {
    const found = setPreview(this.#db, {
      id: preview.id,
      pageTitle: preview.title,
      pageDescription: preview.description,
      frames: preview.frames ? 1 : 0,
      gone: isGone(preview.error) ? 1 : 0,
      shots: preview.shots.length,
      at,
    });
    if (found === 1) setPageText(this.#db, { id: preview.id, text: preview.text });
    return found === 1;
  }

  search(words: string, limit: number): readonly Hit[] {
    const query = toQuery(words);
    if (query === "") return [];
    return searchItems(this.#db, { query, limit }).map(({ id, snippet }) => ({
      id: id ?? "",
      snippet: snippet ?? "",
    }));
  }

  shown(ids: readonly ItemId[], at: number): void {
    for (const id of ids) markShown(this.#db, { id, at });
  }

  note(notes: readonly Note[]): void {
    for (const entry of notes) insertEvent(this.#db, entry);
  }

  events(since: number, limit: number): readonly LogEvent[] {
    return eventsSince(this.#db, { seq: since, limit }).map(toEvent);
  }

  [Symbol.dispose](): void {
    this.#db.close();
  }
}
