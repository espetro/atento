import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { embedOf } from "../src/domain/item.ts";
import { MIGRATIONS } from "../src/library/schema.ts";
import { idOf, sentSave, startHub, TempDir, TOKEN } from "./hub.ts";
import type { Hub } from "./hub.ts";

type Item = {
  id: string;
  state: string;
  title: string;
  tags: string;
  note: string;
  revision: number;
};

const send = (hub: Hub, path: string, body: unknown, token = TOKEN): Promise<Response> =>
  fetch(`${hub.url}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
const changes = async (hub: Hub, since = 0): Promise<Item[]> =>
  (JSON.parse(await (await hub.changes(since)).text()) as { items: Item[] }).items;

test("a decision is a change: it gets a revision, survives a restart and can be taken back", async () => {
  using directory = new TempDir();
  const id = idOf(1);
  {
    await using hub = await startHub(directory.path);
    await hub.post(sentSave(1));
    await hub.post(sentSave(2));
    const kept = await send(hub, "/v1/edit", { id, state: "kept", tags: "a, b" });
    assert.equal(kept.status, 200);
    assert.equal(((await kept.json()) as Item).revision, 3);
    // Saying the same again, and a retried save, change nothing.
    await send(hub, "/v1/edit", { id, state: "kept" });
    await hub.post(sentSave(1));
    assert.deepEqual(
      (await changes(hub, 2)).map((item) => [item.id, item.state, item.revision]),
      [[id, "kept", 3]],
    );
  }
  await using hub = await startHub(directory.path);
  // A field left out stays.
  await send(hub, "/v1/edit", { id, state: "inbox", title: "T", note: "ñ\n👋" });
  const [item] = await changes(hub, 3);
  assert.deepEqual(
    [item?.state, item?.title, item?.tags, item?.note, item?.revision],
    ["inbox", "T", "a, b", "ñ\n👋", 4],
  );
});

test("an edit needs the token, a known item and a known state", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await hub.post(sentSave(1));
  const id = idOf(1);
  assert.equal((await send(hub, "/v1/edit", { id, state: "kept" }, "wrong")).status, 401);
  assert.equal((await send(hub, "/v1/shown", { ids: [id] }, "wrong")).status, 401);
  assert.equal((await send(hub, "/v1/edit", { id: idOf(2), state: "kept" })).status, 404);
  assert.equal((await send(hub, "/v1/edit", { id, state: "deleted" })).status, 400);
  assert.equal((await send(hub, "/v1/edit", { id, title: "x".repeat(501) })).status, 400);
  assert.deepEqual(
    (await changes(hub)).map((item) => [item.state, item.revision]),
    [["inbox", 1]],
  );
});

test("the first time an item is offered is remembered, without becoming a change", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await hub.post(sentSave(1));
  const ids = [idOf(1)];
  const firstShown = (): number => {
    using db = new DatabaseSync(join(directory.path, "library.db"), { readOnly: true });
    const row = db.prepare("select first_shown_at as at from items").get() as { at: number };
    return row.at;
  };
  assert.equal((await send(hub, "/v1/shown", { ids })).status, 200);
  const at = firstShown();
  assert.ok(at > 0);
  await send(hub, "/v1/shown", { ids });
  assert.equal(firstShown(), at);
  assert.equal((await changes(hub))[0]?.revision, 1);
});

test("what was saved before triage existed starts untriaged and keeps its history", async () => {
  using directory = new TempDir();
  const db = new DatabaseSync(join(directory.path, "library.db"));
  for (const migration of MIGRATIONS.slice(0, 3)) db.exec(migration);
  db.exec("PRAGMA user_version = 3");
  db.prepare("insert into items values (?, ?, ?, 1, 7)").run(
    idOf(1),
    "https://example.com/old",
    sentSave(1).savedAt,
  );
  db.close();
  await using hub = await startHub(directory.path);
  assert.deepEqual(
    (await changes(hub)).map((item) => [item.id, item.state, item.title, item.revision]),
    [[idOf(1), "inbox", "", 7]],
  );
});

test("only posts and videos of the four sites are framed", () => {
  const framed: readonly (readonly [string, string])[] = [
    ["https://www.instagram.com/reel/Ab_-1/?igsh=x", "https://www.instagram.com/reel/Ab_-1/embed/"],
    ["https://instagram.com/someone/p/Ab1/", "https://www.instagram.com/p/Ab1/embed/"],
    [
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=2",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    ["https://youtu.be/dQw4w9WgXcQ?si=a", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://x.com/a/status/123?s=20", "https://platform.twitter.com/embed/Tweet.html?id=123"],
    [
      "https://www.linkedin.com/posts/a_b-activity-7212345678901234567-xY?rcm=z",
      "https://www.linkedin.com/embed/feed/update/urn:li:activity:7212345678901234567",
    ],
  ];
  for (const [link, frame] of framed) assert.equal(embedOf(link), frame, link);
  for (const link of [
    "https://instagram.com.evil.example/reel/a/",
    "https://evil.example/instagram.com/reel/a/",
    "https://www.youtube.com/watch?v=../../x",
    "https://www.youtube.com/@channel",
    "https://x.com/search?q=a",
    "https://github.com/a/b",
    "not a link",
  ]) {
    assert.equal(embedOf(link), null, link);
  }
});
