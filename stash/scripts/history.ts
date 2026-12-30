/**
 * Reads the audit log of a library. It never writes to it.
 *   node scripts/history.ts                 the last 50 events
 *   node scripts/history.ts --item <id>     everything about one item
 *   node scripts/history.ts --errors        refusals and page errors
 *   node scripts/history.ts --replay <new.db> [--until <seq>]   the library as it was back then
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import * as v from "valibot";
import { replay } from "../src/library/replay.ts";

const { values } = parseArgs({
  options: {
    item: { type: "string" },
    errors: { type: "boolean" },
    replay: { type: "string" },
    until: { type: "string" },
    last: { type: "string", default: "50" },
  },
});
const directory = process.env["STASH_DATA_DIR"] ?? join(homedir(), ".local", "share", "stash");
const db = new DatabaseSync(join(directory, "library.db"), { readOnly: true });

if (values.replay !== undefined) {
  if (existsSync(values.replay)) throw new Error("Give a new file: replay does not overwrite.");
  replay(db, values.replay, values.until === undefined ? undefined : Number(values.until));
  console.log(`Replayed into ${values.replay}`);
} else {
  const Event = v.object({
    seq: v.number(),
    at: v.number(),
    source: v.string(),
    kind: v.string(),
    item_id: v.nullable(v.string()),
    before: v.nullable(v.string()),
    after: v.nullable(v.string()),
    detail: v.string(),
  });
  const where =
    values.item !== undefined
      ? "item_id = ?"
      : values.errors === true
        ? "kind IN ('refused', 'error') AND ? IS NULL"
        : "? IS NULL";
  const rows = db
    .prepare(`SELECT * FROM events WHERE ${where} ORDER BY seq DESC LIMIT ?`)
    .all(values.item ?? null, values.item === undefined ? Number(values.last) : -1);
  const State = v.record(v.string(), v.unknown());
  for (const row of rows.toReversed()) {
    const event = v.parse(Event, row);
    const before = v.parse(State, JSON.parse(event.before ?? "{}"));
    const after = v.parse(State, JSON.parse(event.after ?? "{}"));
    const changed = Object.keys(after)
      .filter((key) => event.before !== null && before[key] !== after[key])
      .map((key) => `${key}: ${JSON.stringify(before[key])} -> ${JSON.stringify(after[key])}`)
      .join(", ");
    const what = [event.item_id, changed, event.detail].filter(Boolean).join("  ");
    console.log(
      `${event.seq}  ${new Date(event.at).toISOString()}  ${event.source}  ${event.kind}  ${what}`,
    );
  }
}
db.close();
