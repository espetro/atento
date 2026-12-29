// Written by scripts/queries.ts. Edit the .sql files and run pnpm queries, never this file.
import type { DatabaseSync } from "node:sqlite";
import { asInteger, asText } from "./columns.ts";

export type ChangesSinceRow = {
  readonly id: string;
  readonly url: string;
  readonly saved_at: string;
  readonly received_at: number;
  readonly revision: number;
};
export const changesSince = (
  db: DatabaseSync,
  params: { readonly revision: number; readonly limit: number },
): ChangesSinceRow[] =>
  db
    .prepare(
      "select id, url, saved_at, received_at, revision\nfrom items\nwhere revision > ?\norder by revision\nlimit ?",
    )
    .all(params.revision, params.limit)
    .map((row) => ({
      id: asText(row["id"]),
      url: asText(row["url"]),
      saved_at: asText(row["saved_at"]),
      received_at: asInteger(row["received_at"]),
      revision: asInteger(row["revision"]),
    }));

export type FindItemRow = { readonly url: string; readonly revision: number };
export const findItem = (db: DatabaseSync, params: { readonly id: string }): FindItemRow | null => {
  const row = db.prepare("select url, revision from items where id = ?").get(params.id);
  if (row === undefined) return null;
  return { url: asText(row["url"]), revision: asInteger(row["revision"]) };
};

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
