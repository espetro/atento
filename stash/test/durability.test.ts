import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { startHub, TempDir } from "./hub.ts";

const save = (n: number) => ({
  id: `durable-${n}`,
  url: `https://example.com/${n}`,
  savedAt: "2026-12-29T12:00:00Z",
});
type Page = { items: { id: string; revision: number }[]; next: number; more: boolean };

/** 32 at a time: macOS resets connections once 128 are waiting, which is not what this tests. */
const sendAll = async (send: (n: number) => Promise<unknown>): Promise<void> => {
  const numbers = Array.from({ length: 600 }, (_, n) => n).values();
  const sender = async (): Promise<void> => {
    // oxlint-disable-next-line no-await-in-loop -- each sender waits for its reply
    for (const n of numbers) await send(n);
  };
  await Promise.all(Array.from({ length: 32 }, sender));
};

const readAll = async (changes: (since: number) => Promise<Response>): Promise<Page["items"]> => {
  const items: Page["items"] = [];
  for (let since = 0, more = true; more;) {
    // oxlint-disable-next-line no-await-in-loop -- each page starts where the last one ended
    const page = (await (await changes(since)).json()) as Page;
    items.push(...page.items);
    ({ next: since, more } = page);
  }
  return items;
};

test("kill -9 in the middle of 600 saves loses nothing that was confirmed", async () => {
  using directory = new TempDir();
  const confirmed = new Set<string>();
  {
    await using hub = await startHub(directory.path);
    const killed: Promise<unknown>[] = [];
    const send = async (n: number): Promise<void> => {
      try {
        const reply = await hub.post(save(n));
        const body = (await reply.json()) as { saved?: string };
        if (body.saved !== undefined) confirmed.add(body.saved);
      } catch {
        // The connection died with the hub. An unconfirmed save may be lost: the phone still has it.
      }
      if (confirmed.size >= 250 && killed.length === 0) killed.push(hub.stop("SIGKILL"));
    };
    await sendAll(send);
    await Promise.all(killed);
  }
  assert.ok(
    confirmed.size >= 250 && confirmed.size < 600,
    `killed too early or too late: ${confirmed.size}`,
  );

  await using hub = await startHub(directory.path);
  const before = new Set((await readAll(hub.changes)).map((item) => item.id));
  assert.deepEqual(
    [...confirmed].filter((id) => !before.has(id)),
    [],
  );

  // The phone resends everything it is unsure about.
  await sendAll((n) => hub.post(save(n)));
  const items = await readAll(hub.changes);
  assert.equal(items.length, 600);
  assert.deepEqual(
    items.map((item) => item.revision),
    items.map((_, index) => index + 1),
  );
});

test("SIGTERM shuts down cleanly", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  assert.equal((await hub.post(save(1))).status, 201);
  assert.equal(await hub.stop("SIGTERM"), 0);
});

test("the hub makes its own token once, readable only by its owner", async () => {
  using directory = new TempDir();
  const path = join(directory.path, "token");
  const tokens: string[] = [];
  for (let start = 0; start < 2; start++) {
    // oxlint-disable-next-line no-await-in-loop -- the second start must see the first one's token
    await using hub = await startHub(directory.path, null);
    const token = readFileSync(path, "utf8").trim();
    // oxlint-disable-next-line no-await-in-loop
    const reply = await fetch(`${hub.url}/v1/changes`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(reply.status, 200);
    tokens.push(token);
  }
  assert.match(tokens[0] ?? "", /^[0-9a-f]{64}$/);
  assert.equal(tokens[0], tokens[1]);
  assert.equal(statSync(path).mode & 0o777, 0o600);
});
