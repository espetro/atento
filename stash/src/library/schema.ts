import type { DatabaseSync } from "node:sqlite";
import * as v from "valibot";

const OLD_ID = `id GLOB '${"[0-9]".repeat(17)}-${"[0-9]".repeat(9)}'`;

/** Append only. A released migration is never edited; its position is its version. */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE items (
     id TEXT PRIMARY KEY,
     url TEXT NOT NULL,
     saved_at TEXT NOT NULL,
     received_at INTEGER NOT NULL,
     revision INTEGER NOT NULL UNIQUE
   ) STRICT`,

  // IDs become Unix time. Old ones held the local time to the millisecond, so nothing is lost.
  `UPDATE items SET saved_at =
     substr(id, 1, 4) || '-' || substr(id, 5, 2) || '-' || substr(id, 7, 2) || 'T' ||
     substr(id, 9, 2) || ':' || substr(id, 11, 2) || ':' || substr(id, 13, 2) || '.' ||
     substr(id, 15, 3) || substr(saved_at, 20)
   WHERE ${OLD_ID};
   UPDATE items SET id = unixepoch(saved_at) || substr(saved_at, 21, 3) || substr(id, -3)
   WHERE ${OLD_ID}`,

  // Remembers the last revision given out, so deleting the newest item cannot make one repeat.
  `CREATE TABLE history (
     only_row INTEGER PRIMARY KEY CHECK (only_row = 1),
     last_revision INTEGER NOT NULL
   ) STRICT;
   INSERT INTO history SELECT 1, COALESCE(MAX(revision), 0) FROM items;
   CREATE TRIGGER history_insert AFTER INSERT ON items BEGIN
     UPDATE history SET last_revision = NEW.revision;
   END;
   CREATE TRIGGER history_update AFTER UPDATE OF revision ON items BEGIN
     UPDATE history SET last_revision = NEW.revision;
   END`,

  // Triage. first_shown_at is when the owner was first offered the item, for the 14 day rule.
  `ALTER TABLE items ADD COLUMN state TEXT NOT NULL DEFAULT 'inbox'
     CHECK (state IN ('inbox', 'kept', 'discarded'));
   ALTER TABLE items ADD COLUMN title TEXT NOT NULL DEFAULT '';
   ALTER TABLE items ADD COLUMN note TEXT NOT NULL DEFAULT '';
   ALTER TABLE items ADD COLUMN tags TEXT NOT NULL DEFAULT '';
   ALTER TABLE items ADD COLUMN first_shown_at INTEGER`,
];

const Version = v.object({ user_version: v.number() });

export const migrate = (db: DatabaseSync): void => {
  const version = v.parse(Version, db.prepare("PRAGMA user_version").get()).user_version;
  if (version > MIGRATIONS.length) {
    throw new Error(`The library is at version ${version}, newer than this hub understands.`);
  }
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.exec(`BEGIN IMMEDIATE; ${MIGRATIONS[i] ?? ""}; PRAGMA user_version = ${i + 1}; COMMIT`);
  }
};
