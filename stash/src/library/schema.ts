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

  // The audit log. Triggers write it, so no change to an item can be committed without its event.
  // A later migration that adds a column must drop and recreate these triggers with it.
  `CREATE TABLE events (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     at INTEGER NOT NULL,
     source TEXT NOT NULL CHECK (source IN ('library', 'hub', 'page')),
     kind TEXT NOT NULL,
     item_id TEXT,
     before TEXT,
     after TEXT,
     detail TEXT NOT NULL DEFAULT ''
   ) STRICT;
   CREATE INDEX events_item ON events (item_id, seq);
   INSERT INTO events (at, source, kind, item_id, after)
     SELECT CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library', 'item.baseline', id, json_object('id', items.id, 'url', items.url, 'saved_at', items.saved_at, 'received_at', items.received_at, 'revision', items.revision, 'state', items.state, 'title', items.title, 'note', items.note, 'tags', items.tags, 'first_shown_at', items.first_shown_at)
     FROM items ORDER BY revision;
   CREATE TRIGGER events_insert AFTER INSERT ON items BEGIN
     INSERT INTO events (at, source, kind, item_id, after)
     VALUES (CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library', 'item.saved', NEW.id, json_object('id', NEW.id, 'url', NEW.url, 'saved_at', NEW.saved_at, 'received_at', NEW.received_at, 'revision', NEW.revision, 'state', NEW.state, 'title', NEW.title, 'note', NEW.note, 'tags', NEW.tags, 'first_shown_at', NEW.first_shown_at));
   END;
   CREATE TRIGGER events_update AFTER UPDATE ON items BEGIN
     INSERT INTO events (at, source, kind, item_id, before, after)
     VALUES (CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library',
       CASE WHEN OLD.revision = NEW.revision THEN 'item.shown' ELSE 'item.changed' END,
       NEW.id, json_object('id', OLD.id, 'url', OLD.url, 'saved_at', OLD.saved_at, 'received_at', OLD.received_at, 'revision', OLD.revision, 'state', OLD.state, 'title', OLD.title, 'note', OLD.note, 'tags', OLD.tags, 'first_shown_at', OLD.first_shown_at), json_object('id', NEW.id, 'url', NEW.url, 'saved_at', NEW.saved_at, 'received_at', NEW.received_at, 'revision', NEW.revision, 'state', NEW.state, 'title', NEW.title, 'note', NEW.note, 'tags', NEW.tags, 'first_shown_at', NEW.first_shown_at));
   END;
   CREATE TRIGGER events_delete AFTER DELETE ON items BEGIN
     INSERT INTO events (at, source, kind, item_id, before)
     VALUES (CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library', 'item.deleted', OLD.id, json_object('id', OLD.id, 'url', OLD.url, 'saved_at', OLD.saved_at, 'received_at', OLD.received_at, 'revision', OLD.revision, 'state', OLD.state, 'title', OLD.title, 'note', OLD.note, 'tags', OLD.tags, 'first_shown_at', OLD.first_shown_at));
   END`,
  // What unpacking finds. The screenshots are files beside the library: they can be made again.
  `ALTER TABLE items ADD COLUMN page_title TEXT NOT NULL DEFAULT '';
   ALTER TABLE items ADD COLUMN page_description TEXT NOT NULL DEFAULT '';
   ALTER TABLE items ADD COLUMN frames INTEGER NOT NULL DEFAULT 0 CHECK (frames IN (0, 1));
   ALTER TABLE items ADD COLUMN shots INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE items ADD COLUMN unpacked_at INTEGER NOT NULL DEFAULT 0;
   DROP TRIGGER events_insert;
   DROP TRIGGER events_update;
   DROP TRIGGER events_delete;
   CREATE TRIGGER events_insert AFTER INSERT ON items BEGIN
     INSERT INTO events (at, source, kind, item_id, after)
     VALUES (CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library', 'item.saved', NEW.id, json_object('id', NEW.id, 'url', NEW.url, 'saved_at', NEW.saved_at, 'received_at', NEW.received_at, 'revision', NEW.revision, 'state', NEW.state, 'title', NEW.title, 'note', NEW.note, 'tags', NEW.tags, 'first_shown_at', NEW.first_shown_at, 'page_title', NEW.page_title, 'page_description', NEW.page_description, 'frames', NEW.frames, 'shots', NEW.shots, 'unpacked_at', NEW.unpacked_at));
   END;
   CREATE TRIGGER events_update AFTER UPDATE ON items BEGIN
     INSERT INTO events (at, source, kind, item_id, before, after)
     VALUES (CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library',
       CASE WHEN OLD.revision = NEW.revision THEN 'item.shown' ELSE 'item.changed' END,
       NEW.id, json_object('id', OLD.id, 'url', OLD.url, 'saved_at', OLD.saved_at, 'received_at', OLD.received_at, 'revision', OLD.revision, 'state', OLD.state, 'title', OLD.title, 'note', OLD.note, 'tags', OLD.tags, 'first_shown_at', OLD.first_shown_at, 'page_title', OLD.page_title, 'page_description', OLD.page_description, 'frames', OLD.frames, 'shots', OLD.shots, 'unpacked_at', OLD.unpacked_at), json_object('id', NEW.id, 'url', NEW.url, 'saved_at', NEW.saved_at, 'received_at', NEW.received_at, 'revision', NEW.revision, 'state', NEW.state, 'title', NEW.title, 'note', NEW.note, 'tags', NEW.tags, 'first_shown_at', NEW.first_shown_at, 'page_title', NEW.page_title, 'page_description', NEW.page_description, 'frames', NEW.frames, 'shots', NEW.shots, 'unpacked_at', NEW.unpacked_at));
   END;
   CREATE TRIGGER events_delete AFTER DELETE ON items BEGIN
     INSERT INTO events (at, source, kind, item_id, before)
     VALUES (CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library', 'item.deleted', OLD.id, json_object('id', OLD.id, 'url', OLD.url, 'saved_at', OLD.saved_at, 'received_at', OLD.received_at, 'revision', OLD.revision, 'state', OLD.state, 'title', OLD.title, 'note', OLD.note, 'tags', OLD.tags, 'first_shown_at', OLD.first_shown_at, 'page_title', OLD.page_title, 'page_description', OLD.page_description, 'frames', OLD.frames, 'shots', OLD.shots, 'unpacked_at', OLD.unpacked_at));
   END`,
  // Full-text search. The index follows items through triggers. Page text lives only here: unpacking
  // can fetch it again, and it would swell the audit log, so it is not an items column.
  `CREATE VIRTUAL TABLE search USING fts5(
     id UNINDEXED, url, title, tags, note, page_title, page_description, text,
     tokenize = "unicode61 remove_diacritics 2"
   );
   INSERT INTO search (id, url, title, tags, note, page_title, page_description, text)
     SELECT id, url, title, tags, note, page_title, page_description, '' FROM items;
   CREATE TRIGGER search_insert AFTER INSERT ON items BEGIN
     INSERT INTO search (id, url, title, tags, note, page_title, page_description, text)
     VALUES (NEW.id, NEW.url, NEW.title, NEW.tags, NEW.note, NEW.page_title, NEW.page_description, '');
   END;
   CREATE TRIGGER search_update AFTER UPDATE OF url, title, tags, note, page_title, page_description ON items BEGIN
     UPDATE search SET url = NEW.url, title = NEW.title, tags = NEW.tags, note = NEW.note,
       page_title = NEW.page_title, page_description = NEW.page_description
     WHERE id = NEW.id;
   END;
   CREATE TRIGGER search_delete AFTER DELETE ON items BEGIN
     DELETE FROM search WHERE id = OLD.id;
   END`,
  // Review: when something was decided, how long "not now" lasts, and pages that no longer exist.
  `ALTER TABLE items ADD COLUMN decided_at INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE items ADD COLUMN later_until INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE items ADD COLUMN gone INTEGER NOT NULL DEFAULT 0 CHECK (gone IN (0, 1));
   DROP TRIGGER events_insert;
   DROP TRIGGER events_update;
   DROP TRIGGER events_delete;
   UPDATE items SET gone = 1 WHERE id IN (SELECT item_id FROM events WHERE kind = 'unpack.failed'
     AND (detail LIKE '%The site answered 404.%' OR detail LIKE '%The site answered 410.%'));
   CREATE TRIGGER events_insert AFTER INSERT ON items BEGIN
     INSERT INTO events (at, source, kind, item_id, after)
     VALUES (CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library', 'item.saved', NEW.id, json_object('id', NEW.id, 'url', NEW.url, 'saved_at', NEW.saved_at, 'received_at', NEW.received_at, 'revision', NEW.revision, 'state', NEW.state, 'title', NEW.title, 'note', NEW.note, 'tags', NEW.tags, 'first_shown_at', NEW.first_shown_at, 'page_title', NEW.page_title, 'page_description', NEW.page_description, 'frames', NEW.frames, 'shots', NEW.shots, 'unpacked_at', NEW.unpacked_at, 'decided_at', NEW.decided_at, 'later_until', NEW.later_until, 'gone', NEW.gone));
   END;
   CREATE TRIGGER events_update AFTER UPDATE ON items BEGIN
     INSERT INTO events (at, source, kind, item_id, before, after)
     VALUES (CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library',
       CASE WHEN OLD.revision = NEW.revision THEN 'item.shown' ELSE 'item.changed' END,
       NEW.id, json_object('id', OLD.id, 'url', OLD.url, 'saved_at', OLD.saved_at, 'received_at', OLD.received_at, 'revision', OLD.revision, 'state', OLD.state, 'title', OLD.title, 'note', OLD.note, 'tags', OLD.tags, 'first_shown_at', OLD.first_shown_at, 'page_title', OLD.page_title, 'page_description', OLD.page_description, 'frames', OLD.frames, 'shots', OLD.shots, 'unpacked_at', OLD.unpacked_at, 'decided_at', OLD.decided_at, 'later_until', OLD.later_until, 'gone', OLD.gone), json_object('id', NEW.id, 'url', NEW.url, 'saved_at', NEW.saved_at, 'received_at', NEW.received_at, 'revision', NEW.revision, 'state', NEW.state, 'title', NEW.title, 'note', NEW.note, 'tags', NEW.tags, 'first_shown_at', NEW.first_shown_at, 'page_title', NEW.page_title, 'page_description', NEW.page_description, 'frames', NEW.frames, 'shots', NEW.shots, 'unpacked_at', NEW.unpacked_at, 'decided_at', NEW.decided_at, 'later_until', NEW.later_until, 'gone', NEW.gone));
   END;
   CREATE TRIGGER events_delete AFTER DELETE ON items BEGIN
     INSERT INTO events (at, source, kind, item_id, before)
     VALUES (CAST(unixepoch('subsec') * 1000 AS INTEGER), 'library', 'item.deleted', OLD.id, json_object('id', OLD.id, 'url', OLD.url, 'saved_at', OLD.saved_at, 'received_at', OLD.received_at, 'revision', OLD.revision, 'state', OLD.state, 'title', OLD.title, 'note', OLD.note, 'tags', OLD.tags, 'first_shown_at', OLD.first_shown_at, 'page_title', OLD.page_title, 'page_description', OLD.page_description, 'frames', OLD.frames, 'shots', OLD.shots, 'unpacked_at', OLD.unpacked_at, 'decided_at', OLD.decided_at, 'later_until', OLD.later_until, 'gone', OLD.gone));
   END`,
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
