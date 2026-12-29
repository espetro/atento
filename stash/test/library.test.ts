import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import * as fc from "fast-check";
import * as v from "valibot";
import { parseSave, Revision } from "../src/domain/item.ts";
import type { Save } from "../src/domain/item.ts";
import { MIGRATIONS } from "../src/library/schema.ts";
import { SqliteLibrary } from "../src/library/sqlite.ts";
import { sentSave, TempDir } from "./hub.ts";

/** Fixed seed while iterating, so a failure is yours and not chance. The gate explores fresh ones. */
const explore = process.env["STASH_EXPLORE"] === "1";
const settings = explore ? { numRuns: 1000 } : { numRuns: 60, seed: 20261229 };

const saveOf = (input: unknown): Save => {
  const save = parseSave(input);
  assert.ok(save !== null);
  return save;
};
const zero = v.parse(Revision, 0);
// Few ids and links, so that retries and clashes are common.
const saves = fc
  .record({ id: fc.integer({ min: 0, max: 7 }), url: fc.integer({ min: 0, max: 2 }) })
  .map(({ id, url }) => saveOf(sentSave(id, `https://example.com/${url}`)));

const readAll = (library: SqliteLibrary, pageSize: number, from: Revision = zero) => {
  const items = [];
  for (let since = from, more = true; more;) {
    const page = library.changesSince(since, pageSize);
    assert.ok(!page.more || page.next > since, "paging must move forward");
    items.push(...page.items);
    since = page.next;
    more = page.more;
  }
  return items;
};

test("the library behaves like a list that ignores repeated ids, across restarts", () => {
  const step = fc.oneof(
    { weight: 6, arbitrary: saves.map((save) => ({ kind: "save" as const, save })) },
    { weight: 1, arbitrary: fc.constant({ kind: "restart" as const }) },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant("read" as const),
        size: fc.integer({ min: 1, max: 4 }),
        skip: fc.nat({ max: 8 }),
      }),
    },
  );
  return fc.assert(
    fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
      using directory = new TempDir();
      const path = join(directory.path, "library.db");
      let library = new SqliteLibrary(path);
      const model: Save[] = [];
      try {
        for (const current of steps) {
          if (current.kind === "restart") {
            library[Symbol.dispose]();
            library = new SqliteLibrary(path);
          } else if (current.kind === "read") {
            const from = v.parse(Revision, Math.min(current.skip, model.length));
            assert.deepEqual(
              readAll(library, current.size, from).map((item) => item.id),
              model.slice(from).map((save) => save.id),
            );
          } else {
            const { save } = current;
            const at = model.findIndex((known) => known.id === save.id);
            const outcome = library.save(save, 1);
            if (at === -1) {
              model.push(save);
              assert.deepEqual(outcome, { kind: "stored", revision: model.length });
            } else if (model[at]?.url === save.url) {
              assert.deepEqual(outcome, { kind: "duplicate", revision: at + 1 });
            } else {
              assert.deepEqual(outcome, { kind: "conflict" });
            }
          }
        }
        assert.deepEqual(
          readAll(library, 3).map(({ id, url }) => ({ id, url })),
          model.map(({ id, url }) => ({ id, url })),
        );
      } finally {
        library[Symbol.dispose]();
      }
    }),
    settings,
  );
});

test("a phone that keeps a link until it is confirmed loses none and repeats none", () => {
  const network = fc.constantFrom("ok", "request lost", "reply lost");
  return fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 12 }),
      fc.array(network, { maxLength: 60 }),
      (count, weather) => {
        using library = new SqliteLibrary(":memory:");
        const queue = new Map(
          Array.from({ length: count }, (_, n) => {
            const save = saveOf(sentSave(n, `https://example.com/${n}`));
            return [save.id, save] as const;
          }),
        );
        const conditions = weather.values();
        while (queue.size > 0) {
          for (const save of queue.values()) {
            const condition = conditions.next().value ?? "ok";
            if (condition === "request lost") continue;
            const outcome = library.save(save, 1);
            if (condition === "ok" && outcome.kind !== "conflict") queue.delete(save.id);
          }
        }
        assert.deepEqual(
          readAll(library, 5)
            .map((item) => item.url)
            .toSorted(),
          Array.from({ length: count }, (_, n) => `https://example.com/${n}`).toSorted(),
        );
      },
    ),
    settings,
  );
});

const pad = (n: number): string => String(Math.floor(n)).padStart(2, "0");
// What the first Shortcut sent: the local time in the id, and a savedAt read just before it.
const oldSaves = fc
  .record({
    at: fc.integer({ min: Date.UTC(2026, 11, 1), max: Date.UTC(2030, 0, 1) }),
    zone: fc.integer({ min: -48, max: 56 }).map((quarters) => quarters * 15),
    random: fc.integer({ min: 100_000_000, max: 999_999_999 }),
  })
  .map(({ at, zone, random }) => {
    const local = new Date(at + zone * 60_000).toISOString().slice(0, -1);
    const size = Math.abs(zone);
    const offset = zone === 0 ? "Z" : `${zone < 0 ? "-" : "+"}${pad(size / 60)}:${pad(size % 60)}`;
    return {
      id: `${local.replaceAll(/\D/g, "")}-${random}`,
      url: `https://example.com/${random}`,
      savedAt: `${local.slice(0, 19)}${offset}`,
      expected: `${at}${String(random).slice(-3)}`,
    };
  });

test("saves stored with old ids get the id that a retry of them would get", () =>
  fc.assert(
    fc.property(
      fc.uniqueArray(oldSaves, { maxLength: 12, selector: (save) => save.expected }),
      (old) => {
        using directory = new TempDir();
        const path = join(directory.path, "library.db");
        const db = new DatabaseSync(path);
        db.exec(`${MIGRATIONS[0] ?? ""}; PRAGMA user_version = 1`);
        const insert = db.prepare("INSERT INTO items VALUES (?, ?, ?, 1, ?)");
        for (const [n, { id, url, savedAt }] of old.entries()) insert.run(id, url, savedAt, n + 1);
        db.close();
        using library = new SqliteLibrary(path);
        const retries = old.map(saveOf);
        assert.deepEqual(
          readAll(library, 5).map(({ id, url, savedAt }) => ({ id, url, savedAt })),
          retries,
        );
        for (const [n, save] of retries.entries()) {
          assert.equal(save.id, old[n]?.expected);
          assert.deepEqual(library.save(save, 2), { kind: "duplicate", revision: n + 1 });
        }
        const next = library.save(saveOf(sentSave(1)), 2);
        assert.deepEqual(next, { kind: "stored", revision: old.length + 1 });
      },
    ),
    settings,
  ));

test("a revision is never used twice, even after the newest item is deleted", () => {
  using directory = new TempDir();
  const path = join(directory.path, "library.db");
  using library = new SqliteLibrary(path);
  library.save(saveOf(sentSave(1)), 1);
  library.save(saveOf(sentSave(2)), 1);
  const db = new DatabaseSync(path);
  db.exec("DELETE FROM items WHERE revision = 2");
  db.close();
  assert.deepEqual(library.save(saveOf(sentSave(3)), 1), { kind: "stored", revision: 3 });
});
