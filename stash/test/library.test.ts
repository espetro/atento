import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import * as fc from "fast-check";
import * as v from "valibot";
import { Revision, Save } from "../src/domain/item.ts";
import { SqliteLibrary } from "../src/library/sqlite.ts";
import { TempDir } from "./hub.ts";

/** Fixed seed while iterating, so a failure is yours and not chance. The gate explores fresh ones. */
const explore = process.env["STASH_EXPLORE"] === "1";
const settings = explore ? { numRuns: 1000 } : { numRuns: 60, seed: 20261229 };

const zero = v.parse(Revision, 0);
// Few ids and links, so that retries and clashes are common.
const saves = fc
  .record({ id: fc.integer({ min: 0, max: 7 }), url: fc.integer({ min: 0, max: 2 }) })
  .map(({ id, url }) =>
    v.parse(Save, {
      id: `phone-id-${id}`,
      url: `https://example.com/${url}`,
      savedAt: "2026-12-29T12:00:00Z",
    }),
  );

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
            const save = v.parse(Save, {
              id: `phone-id-${n}`,
              url: `https://example.com/${n}`,
              savedAt: "2026-12-29T12:00:00Z",
            });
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
