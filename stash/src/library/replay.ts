import { DatabaseSync } from "node:sqlite";
import * as v from "valibot";
import { migrate } from "./schema.ts";

const Row = v.record(v.string(), v.union([v.string(), v.number(), v.null()]));
const Change = v.object({ after: v.nullable(v.string()), item_id: v.string() });

/**
 * Builds a new library as it was right after event `until`, from the log alone. Use it to reproduce
 * a fault: the state before an action is `until` = its number minus one.
 */
export const replay = (from: DatabaseSync, to: string, until = Number.MAX_SAFE_INTEGER): void => {
  const db = new DatabaseSync(to);
  try {
    migrate(db);
    const changes = from
      .prepare(
        "SELECT after, item_id FROM events WHERE source = 'library' AND seq <= ? ORDER BY seq",
      )
      .all(until);
    db.exec("BEGIN");
    for (const change of changes) {
      const { after, item_id } = v.parse(Change, change);
      db.prepare("DELETE FROM items WHERE id = ?").run(item_id);
      if (after === null) continue;
      const row = v.parse(Row, JSON.parse(after));
      const names = Object.keys(row);
      db.prepare(
        `INSERT INTO items (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
      ).run(...Object.values(row));
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
};
