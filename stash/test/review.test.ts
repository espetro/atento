import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { isGone } from "../src/domain/item.ts";
import { DECK_SIZE, LATER_MS, themeOf } from "../src/domain/review.ts";
import { MIGRATIONS } from "../src/library/schema.ts";
import { idOf, sentSave, startHub, TempDir, TOKEN } from "./hub.ts";
import type { Hub } from "./hub.ts";

type Item = { id: string; state: string; tags: string; laterUntil: number; decidedAt: number };
type Day = {
  quota: number;
  done: number;
  items: Item[];
  backlog: number;
  setAside: number;
  themes: { theme: string; count: number }[];
};
type Decided = { item: Item; back: Record<string, unknown> };

const call = async (hub: Hub, path: string, body?: unknown, token = TOKEN): Promise<Response> => {
  const headers = { authorization: `Bearer ${token}` };
  return fetch(
    `${hub.url}${path}`,
    body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) },
  );
};
const read = async <T>(reply: Response): Promise<T> => {
  assert.equal(reply.status, 200);
  return (await reply.json()) as T;
};
const midnight = (): number => new Date().setHours(0, 0, 0, 0);
const deck = async (hub: Hub, more = ""): Promise<Day> =>
  read<Day>(await call(hub, `/v1/deck?since=${midnight()}${more}`));
const decide = async (hub: Hub, n: number, verdict: string): Promise<Decided> =>
  read<Decided>(await call(hub, "/v1/decide", { id: idOf(n), verdict }));
const ids = (day: Day): string[] => day.items.map((item) => item.id);
const links = async (hub: Hub, count: number): Promise<void> => {
  // oxlint-disable-next-line no-await-in-loop -- saved in order
  for (let n = 1; n <= count; n++) await hub.post(sentSave(n, `https://example.com/${n}`));
};

test("a deck is the newest links, without search pages, and says what else is waiting", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await links(hub, 10);
  await hub.post(sentSave(11, "https://www.google.com/search?q=chairs"));
  await hub.post(sentSave(12, "https://github.com/example/tool"));
  const day = await deck(hub);
  assert.deepEqual(ids(day), [12, 10, 9, 8, 7, 6, 5, 4].map(idOf));
  assert.deepEqual([day.quota, day.done, day.backlog, day.setAside], [20, 0, 11, 1]);
  assert.deepEqual(day.themes, [
    { theme: "reading", count: 10 },
    { theme: "code", count: 1 },
  ]);
  assert.deepEqual(ids(await deck(hub, "&theme=code")), [idOf(12)]);
});

test("each verdict changes what it says, and undo takes it back, count included", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await links(hub, 5);
  const before = Date.now();
  await decide(hub, 5, "keep");
  await decide(hub, 4, "discard");
  const later = await decide(hub, 3, "later");
  const handed = await decide(hub, 2, "hand");
  assert.ok(later.item.laterUntil >= before + LATER_MS);
  assert.deepEqual([handed.item.state, handed.item.tags], ["kept", "handoff"]);
  const day = await deck(hub);
  assert.deepEqual([ids(day), day.done, day.backlog], [[idOf(1)], 4, 1]);
  await read(await call(hub, "/v1/edit", later.back));
  await read(await call(hub, "/v1/edit", handed.back));
  const undone = await deck(hub);
  assert.deepEqual([ids(undone), undone.done], [[idOf(3), idOf(2), idOf(1)], 2]);
  assert.equal(undone.items[1]?.tags, "");
});

test("a day stops at the quota unless more is asked for", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await links(hub, 30);
  // oxlint-disable-next-line no-await-in-loop -- decided in order
  for (let n = 30; n > 12; n--) await decide(hub, n, "keep");
  assert.equal((await deck(hub)).items.length, 2);
  await decide(hub, 12, "keep");
  await decide(hub, 11, "keep");
  assert.equal((await deck(hub)).items.length, 0);
  assert.equal((await deck(hub, "&more=1")).items.length, DECK_SIZE);
  // Yesterday's decisions do not count against today.
  const tomorrow = await read<Day>(await call(hub, `/v1/deck?since=${Date.now() + 1}`));
  assert.deepEqual([tomorrow.done, tomorrow.items.length], [0, DECK_SIZE]);
});

test("the review calls need the token and sensible input", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await links(hub, 1);
  const id = idOf(1);
  assert.equal((await call(hub, "/v1/deck?since=0", undefined, "wrong")).status, 401);
  assert.equal((await call(hub, "/v1/decide", { id, verdict: "keep" }, "wrong")).status, 401);
  assert.equal((await call(hub, "/v1/deck")).status, 400);
  assert.equal((await call(hub, "/v1/deck?since=0&theme=nope")).status, 400);
  assert.equal((await call(hub, "/v1/decide", { id, verdict: "burn" })).status, 400);
  assert.equal((await call(hub, "/v1/decide", { id: idOf(2), verdict: "keep" })).status, 404);
});

test("a page that no longer exists is set aside, also when it was found out before", async () => {
  assert.deepEqual(
    [404, 410, 403, 500].map((status) => isGone(`The site answered ${status}.`)),
    [true, true, false, false],
  );
  using directory = new TempDir();
  const db = new DatabaseSync(join(directory.path, "library.db"));
  for (const migration of MIGRATIONS.slice(0, 7)) db.exec(migration);
  db.exec("PRAGMA user_version = 7");
  db.exec("UPDATE history SET last_revision = 1");
  db.prepare(
    "insert into items (id, url, saved_at, received_at, revision) values (?, ?, ?, 1, 1)",
  ).run(idOf(1), "https://example.com/gone", sentSave(1).savedAt);
  db.prepare(
    "insert into events (at, source, kind, item_id, detail) values (1, 'hub', 'unpack.failed', ?, ?)",
  ).run(idOf(1), "The site answered 404.");
  db.close();
  await using hub = await startHub(directory.path);
  const day = await deck(hub);
  assert.deepEqual([ids(day), day.setAside], [[], 1]);
});

test("links are themed by their site", () => {
  const themes: readonly (readonly [string, string])[] = [
    ["https://github.com/a/b", "code"],
    ["https://youtu.be/x", "video"],
    ["https://www.linkedin.com/posts/x", "social"],
    ["https://www.linkedin.com/jobs/view/1", "jobs"],
    ["https://jobs.example.com/1", "jobs"],
    ["https://www.amazon.es/dp/1", "things"],
    ["https://notgithub.com/a", "reading"],
    ["not a link", "reading"],
  ];
  for (const [link, theme] of themes) assert.equal(themeOf(link), theme, link);
});
