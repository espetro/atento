// Written by scripts/queries.ts. Edit the .sql files and run pnpm queries, never this file.
import type { DatabaseSync } from "node:sqlite";
import { asInteger, asText } from "./columns.ts";

export type ChangesSinceRow = {
  readonly id: string;
  readonly url: string;
  readonly saved_at: string;
  readonly received_at: number;
  readonly revision: number;
  readonly state: string;
  readonly title: string;
  readonly note: string;
  readonly tags: string;
  readonly page_title: string;
  readonly page_description: string;
  readonly frames: number;
  readonly shots: number;
  readonly unpacked_at: number;
  readonly decided_at: number;
  readonly later_until: number;
  readonly gone: number;
};
export const changesSince = (
  db: DatabaseSync,
  params: { readonly revision: number; readonly limit: number },
): ChangesSinceRow[] =>
  db
    .prepare(
      "select id, url, saved_at, received_at, revision, state, title, note, tags, page_title, page_description, frames, shots, unpacked_at, decided_at, later_until, gone\nfrom items\nwhere revision > ?\norder by revision\nlimit ?",
    )
    .all(params.revision, params.limit)
    .map((row) => ({
      id: asText(row["id"]),
      url: asText(row["url"]),
      saved_at: asText(row["saved_at"]),
      received_at: asInteger(row["received_at"]),
      revision: asInteger(row["revision"]),
      state: asText(row["state"]),
      title: asText(row["title"]),
      note: asText(row["note"]),
      tags: asText(row["tags"]),
      page_title: asText(row["page_title"]),
      page_description: asText(row["page_description"]),
      frames: asInteger(row["frames"]),
      shots: asInteger(row["shots"]),
      unpacked_at: asInteger(row["unpacked_at"]),
      decided_at: asInteger(row["decided_at"]),
      later_until: asInteger(row["later_until"]),
      gone: asInteger(row["gone"]),
    }));

export type EventsSinceRow = {
  readonly seq: number;
  readonly at: number;
  readonly source: string;
  readonly kind: string;
  readonly item_id: string | null;
  readonly before: string | null;
  readonly after: string | null;
  readonly detail: string;
};
export const eventsSince = (
  db: DatabaseSync,
  params: { readonly seq: number; readonly limit: number },
): EventsSinceRow[] =>
  db
    .prepare(
      "select seq, at, source, kind, item_id, before, after, detail\nfrom events\nwhere seq > ?\norder by seq\nlimit ?",
    )
    .all(params.seq, params.limit)
    .map((row) => ({
      seq: asInteger(row["seq"]),
      at: asInteger(row["at"]),
      source: asText(row["source"]),
      kind: asText(row["kind"]),
      item_id: row["item_id"] === null ? null : asText(row["item_id"]),
      before: row["before"] === null ? null : asText(row["before"]),
      after: row["after"] === null ? null : asText(row["after"]),
      detail: asText(row["detail"]),
    }));

export type FindItemRow = { readonly url: string; readonly revision: number };
export const findItem = (db: DatabaseSync, params: { readonly id: string }): FindItemRow | null => {
  const row = db.prepare("select url, revision from items where id = ?").get(params.id);
  if (row === undefined) return null;
  return { url: asText(row["url"]), revision: asInteger(row["revision"]) };
};

export type GetItemRow = {
  readonly id: string;
  readonly url: string;
  readonly saved_at: string;
  readonly received_at: number;
  readonly revision: number;
  readonly state: string;
  readonly title: string;
  readonly note: string;
  readonly tags: string;
  readonly page_title: string;
  readonly page_description: string;
  readonly frames: number;
  readonly shots: number;
  readonly unpacked_at: number;
  readonly decided_at: number;
  readonly later_until: number;
  readonly gone: number;
};
export const getItem = (db: DatabaseSync, params: { readonly id: string }): GetItemRow | null => {
  const row = db
    .prepare(
      "select id, url, saved_at, received_at, revision, state, title, note, tags, page_title, page_description, frames, shots, unpacked_at, decided_at, later_until, gone\nfrom items\nwhere id = ?",
    )
    .get(params.id);
  if (row === undefined) return null;
  return {
    id: asText(row["id"]),
    url: asText(row["url"]),
    saved_at: asText(row["saved_at"]),
    received_at: asInteger(row["received_at"]),
    revision: asInteger(row["revision"]),
    state: asText(row["state"]),
    title: asText(row["title"]),
    note: asText(row["note"]),
    tags: asText(row["tags"]),
    page_title: asText(row["page_title"]),
    page_description: asText(row["page_description"]),
    frames: asInteger(row["frames"]),
    shots: asInteger(row["shots"]),
    unpacked_at: asInteger(row["unpacked_at"]),
    decided_at: asInteger(row["decided_at"]),
    later_until: asInteger(row["later_until"]),
    gone: asInteger(row["gone"]),
  };
};

/** Returns how many rows changed. */
export const insertEvent = (
  db: DatabaseSync,
  params: {
    readonly at: number;
    readonly source: string;
    readonly kind: string;
    readonly itemId: string | null;
    readonly detail: string;
  },
): number =>
  Number(
    db
      .prepare("insert into events (at, source, kind, item_id, detail)\nvalues (?, ?, ?, ?, ?)")
      .run(params.at, params.source, params.kind, params.itemId, params.detail).changes,
  );

/** Returns how many rows changed. */
export const insertItem = (
  db: DatabaseSync,
  params: {
    readonly id: string;
    readonly url: string;
    readonly savedAt: string;
    readonly receivedAt: number;
  },
): number =>
  Number(
    db
      .prepare(
        "insert into items (id, url, saved_at, received_at, revision)\nvalues (?, ?, ?, ?, (select last_revision + 1 from history))\non conflict (id) do nothing",
      )
      .run(params.id, params.url, params.savedAt, params.receivedAt).changes,
  );

/** Returns how many rows changed. */
export const markShown = (
  db: DatabaseSync,
  params: { readonly at: number | null; readonly id: string },
): number =>
  Number(
    db
      .prepare("update items set first_shown_at = ? where id = ? and first_shown_at is null")
      .run(params.at, params.id).changes,
  );

export type ReviewItemsRow = {
  readonly id: string;
  readonly url: string;
  readonly saved_at: string;
  readonly received_at: number;
  readonly revision: number;
  readonly state: string;
  readonly title: string;
  readonly note: string;
  readonly tags: string;
  readonly page_title: string;
  readonly page_description: string;
  readonly frames: number;
  readonly shots: number;
  readonly unpacked_at: number;
  readonly decided_at: number;
  readonly later_until: number;
  readonly gone: number;
};
export const reviewItems = (
  db: DatabaseSync,
  params: { readonly since: number },
): ReviewItemsRow[] =>
  db
    .prepare(
      "select id, url, saved_at, received_at, revision, state, title, note, tags, page_title, page_description, frames, shots, unpacked_at, decided_at, later_until, gone\nfrom items\nwhere state = 'inbox' or decided_at >= ?",
    )
    .all(params.since)
    .map((row) => ({
      id: asText(row["id"]),
      url: asText(row["url"]),
      saved_at: asText(row["saved_at"]),
      received_at: asInteger(row["received_at"]),
      revision: asInteger(row["revision"]),
      state: asText(row["state"]),
      title: asText(row["title"]),
      note: asText(row["note"]),
      tags: asText(row["tags"]),
      page_title: asText(row["page_title"]),
      page_description: asText(row["page_description"]),
      frames: asInteger(row["frames"]),
      shots: asInteger(row["shots"]),
      unpacked_at: asInteger(row["unpacked_at"]),
      decided_at: asInteger(row["decided_at"]),
      later_until: asInteger(row["later_until"]),
      gone: asInteger(row["gone"]),
    }));

export type SearchItemsRow = { readonly id: string | null; readonly snippet: string | null };
export const searchItems = (
  db: DatabaseSync,
  params: { readonly query: string; readonly limit: number },
): SearchItemsRow[] =>
  db
    .prepare(
      "select cast(id as text) as id, cast(snippet(search, 7, '', '', '…', 12) as text) as snippet\nfrom search\nwhere search match cast(? as text)\norder by bm25(search)\nlimit cast(? as integer)",
    )
    .all(params.query, params.limit)
    .map((row) => ({
      id: row["id"] === null ? null : asText(row["id"]),
      snippet: row["snippet"] === null ? null : asText(row["snippet"]),
    }));

/** Returns how many rows changed. */
export const setPageText = (
  db: DatabaseSync,
  params: { readonly text: string; readonly id: string },
): number =>
  Number(
    db
      .prepare("update search\nset text = cast(? as text)\nwhere id = cast(? as text)")
      .run(params.text, params.id).changes,
  );

/** Returns how many rows changed. */
export const setPreview = (
  db: DatabaseSync,
  params: {
    readonly pageTitle: string;
    readonly pageDescription: string;
    readonly frames: number;
    readonly shots: number;
    readonly at: number;
    readonly gone: number;
    readonly id: string;
  },
): number =>
  Number(
    db
      .prepare(
        "update items\nset page_title = ?, page_description = ?, frames = ?, shots = ?,\n    unpacked_at = ?, gone = ?, revision = (select last_revision + 1 from history)\nwhere id = ?",
      )
      .run(
        params.pageTitle,
        params.pageDescription,
        params.frames,
        params.shots,
        params.at,
        params.gone,
        params.id,
      ).changes,
  );

/** Returns how many rows changed. */
export const updateItem = (
  db: DatabaseSync,
  params: {
    readonly state: string;
    readonly title: string;
    readonly note: string;
    readonly tags: string;
    readonly decidedAt: number;
    readonly laterUntil: number;
    readonly id: string;
  },
): number =>
  Number(
    db
      .prepare(
        "update items\nset state = ?, title = ?, note = ?, tags = ?,\n    decided_at = ?, later_until = ?,\n    revision = (select last_revision + 1 from history)\nwhere id = ?",
      )
      .run(
        params.state,
        params.title,
        params.note,
        params.tags,
        params.decidedAt,
        params.laterUntil,
        params.id,
      ).changes,
  );
