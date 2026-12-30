import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { replay } from "../src/library/replay.ts";
import { idOf, sentSave, startHub, TempDir, TOKEN } from "./hub.ts";
import type { Hub } from "./hub.ts";

type Event = {
  seq: number;
  source: string;
  kind: string;
  itemId: string | null;
  before: string | null;
  after: string | null;
  detail: string;
};

const send = (hub: Hub, path: string, body: unknown): Promise<Response> =>
  fetch(`${hub.url}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(body),
  });
const events = async (hub: Hub): Promise<Event[]> => {
  const reply = await fetch(`${hub.url}/v1/events`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  });
  return ((await reply.json()) as { events: Event[] }).events;
};
const state = (row: string | null | undefined): string =>
  (JSON.parse(row ?? "{}") as { state: string }).state;
const rows = (path: string): unknown[] => {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare("SELECT * FROM items ORDER BY revision").all();
  } finally {
    db.close();
  }
};

test("the log tells what happened, and replaying it gives the same library", async () => {
  using directory = new TempDir();
  const id = idOf(1);
  const live = join(directory.path, "library.db");
  {
    await using hub = await startHub(directory.path);
    await hub.post(sentSave(1));
    await hub.post(sentSave(2));
    await send(hub, "/v1/shown", { ids: [id] });
    await send(hub, "/v1/edit", { id, state: "kept", note: 'ñ\n"👋"' });
    await send(hub, "/v1/edit", { id, state: "nonsense" });
    await send(hub, "/v1/log", {
      session: "s1",
      events: [{ at: 1, kind: "error", itemId: id, detail: "boom" }],
    });
    assert.deepEqual(
      (await events(hub)).map((event) => [event.source, event.kind, event.itemId]),
      [
        ["library", "item.saved", id],
        ["library", "item.saved", idOf(2)],
        ["library", "item.shown", id],
        ["library", "item.changed", id],
        ["hub", "refused", null],
        ["page", "error", id],
      ],
    );
    const decision = (await events(hub)).find((event) => event.kind === "item.changed");
    assert.deepEqual([state(decision?.before), state(decision?.after)], ["inbox", "kept"]);
  }
  const source = new DatabaseSync(live, { readOnly: true });
  try {
    replay(source, join(directory.path, "all.db"));
    replay(source, join(directory.path, "earlier.db"), 2);
  } finally {
    source.close();
  }
  assert.deepEqual(rows(join(directory.path, "all.db")), rows(live));
  assert.deepEqual(
    rows(join(directory.path, "earlier.db")).map((row) => (row as { state: string }).state),
    ["inbox", "inbox"],
  );
});

test("the log and the log's readers need the token", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  assert.equal((await fetch(`${hub.url}/v1/events`)).status, 401);
  assert.equal((await fetch(`${hub.url}/v1/log`, { method: "POST", body: "{}" })).status, 401);
  assert.deepEqual(await events(hub), []);
});

test("a crash in the hub is in the log", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await hub.post(sentSave(1));
  // A row the hub cannot read makes the next request fail inside the handler.
  const db = new DatabaseSync(join(directory.path, "library.db"));
  db.exec("ALTER TABLE items RENAME TO gone");
  db.close();
  const reply = await fetch(`${hub.url}/v1/changes`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  });
  assert.equal(reply.status, 500);
  const log = new DatabaseSync(join(directory.path, "library.db"), { readOnly: true });
  const found = log.prepare("SELECT detail FROM events WHERE kind = 'error'").all();
  log.close();
  assert.match((found[0] as { detail: string }).detail, /\/v1\/changes/);
});
