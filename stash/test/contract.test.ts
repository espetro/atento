import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { idOf, sentSave, startHub, TempDir, TOKEN } from "./hub.ts";
import type { Hub } from "./hub.ts";

type Page = {
  items: { id: string; url: string; savedAt: string; receivedAt: number; revision: number }[];
  next: number;
  more: boolean;
};
const pageOf = async (reply: Response): Promise<Page> => (await reply.json()) as Page;

const directory = new TempDir();
let hub: Hub;
before(async () => {
  hub = await startHub(directory.path);
});
after(async () => {
  await hub[Symbol.asyncDispose]();
  directory[Symbol.dispose]();
});

test("a save is confirmed by its id, once, and can be read back", async () => {
  const first = await hub.post(sentSave(1, "https://example.com/ñ?q=日本 👋"));
  assert.equal(first.status, 201);
  const { saved, revision } = (await first.json()) as { saved: string; revision: number };
  assert.equal(saved, idOf(1));
  const retry = await hub.post(sentSave(1, "https://example.com/ñ?q=日本 👋"));
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), { saved, revision });
  const { items, next } = await pageOf(await hub.changes(revision - 1));
  assert.equal(items.length, 1);
  assert.equal(items[0]?.url, "https://example.com/ñ?q=日本 👋");
  assert.equal(items[0]?.savedAt, sentSave(1).savedAt);
  assert.ok(Math.abs((items[0]?.receivedAt ?? 0) - Date.now()) < 60_000);
  assert.equal(next, revision);
});

test("a Shortcut installed before the new ids still works, and a retry adds nothing", async () => {
  const old = {
    id: "20261229145927002-123456789",
    url: "https://example.com/old",
    savedAt: "2026-12-29T14:59:26+01:00",
  };
  const id = `${Date.UTC(2026, 11, 29, 13, 59, 27, 2)}789`;
  const first = await hub.post(old);
  assert.equal(first.status, 201);
  assert.equal(((await first.json()) as { saved: string }).saved, id);
  assert.equal((await hub.post(old)).status, 200);
  const { items } = await pageOf(await hub.changes());
  assert.equal(items.find((item) => item.id === id)?.savedAt, "2026-12-29T14:59:27.002+01:00");
});

test("an id reused for another link is never confirmed", async () => {
  await hub.post(sentSave(2));
  const reply = await hub.post(sentSave(2, "https://example.com/other"));
  assert.equal(reply.status, 409);
  assert.equal("saved" in ((await reply.json()) as object), false);
});

test("a bad save is refused and never confirmed", async () => {
  const bad: unknown[] = [
    "",
    "{",
    "null",
    "[]",
    '"text"',
    {},
    { ...sentSave(3), suffix: "12" },
    { ...sentSave(3), suffix: 123 },
    { ...sentSave(3), suffix: "1 2" },
    sentSave(3, "javascript:alert(1)"),
    sentSave(3, "https://"),
    sentSave(3, `https://e.com/${"a".repeat(8192)}`),
    { ...sentSave(3), savedAt: "yesterday" },
    { ...sentSave(3), savedAt: "2026-13-45T99:00:00Z" },
    { ...sentSave(3), savedAt: 5 },
  ];
  const replies = await Promise.all(bad.map((body) => hub.post(body)));
  assert.deepEqual(
    replies.map((reply) => reply.status),
    bad.map(() => 400),
  );
  const bodies = await Promise.all(replies.map((reply) => reply.json() as Promise<object>));
  assert.ok(bodies.every((body) => !("saved" in body)));
});

const sendQueue = (body: string, token = TOKEN): Promise<Response> =>
  fetch(`${hub.url}/v1/queue`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body,
  });
const line = (value: unknown): string => `${JSON.stringify(value)}\n`;

test("a queue is saved in one request, and sending it again changes nothing", async () => {
  const body = `Links waiting to be sent:\n${line(sentSave(11))}${line(sentSave(12, "https://example.com/ñ"))}`;
  const expected = { saved: [idOf(11), idOf(12)] };
  const first = await sendQueue(body);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), expected);
  const once = await pageOf(await hub.changes());
  assert.equal(once.items.filter((item) => expected.saved.includes(item.id)).length, 2);
  assert.deepEqual(await (await sendQueue(body)).json(), expected);
  assert.deepEqual(await pageOf(await hub.changes()), once);
});

test("a queue hands back every line it did not save", async () => {
  await hub.post(sentSave(21));
  const conflict = line(sentSave(21, "https://example.com/other"));
  const script = line(sentSave(22, "javascript:alert(1)"));
  const reply = await sendQueue(`title\n${conflict}not json\n\n${script}${line(sentSave(23))}`);
  assert.deepEqual(await reply.json(), {
    saved: [idOf(23)],
    refused: `${conflict}not json\n${script}`,
  });
});

test("a queue without a title keeps its first link, and an empty one is fine", async () => {
  const reply = await sendQueue(line(sentSave(31)));
  assert.deepEqual(await reply.json(), { saved: [idOf(31)] });
  assert.deepEqual(await (await sendQueue("title\n")).json(), { saved: [] });
});

test("a queue needs the token", async () => {
  const reply = await sendQueue(line(sentSave(41)), `${TOKEN}x`);
  assert.equal(reply.status, 401);
  assert.equal("saved" in ((await reply.json()) as object), false);
});

test("everything except the empty page and health needs the token", async () => {
  const wrong = [undefined, "", TOKEN, "Bearer ", `Bearer ${TOKEN}x`, `bearer ${TOKEN}`];
  const statuses = await Promise.all(
    wrong.flatMap((authorization) => {
      const headers: Record<string, string> = authorization === undefined ? {} : { authorization };
      return [
        fetch(`${hub.url}/v1/changes`, { headers }),
        fetch(`${hub.url}/v1/inbox`, {
          method: "POST",
          headers,
          body: JSON.stringify(sentSave(4)),
        }),
      ].map(async (reply) => (await reply).status);
    }),
  );
  assert.deepEqual(
    statuses,
    statuses.map(() => 401),
  );
});

test("a revision must be a whole number", async () => {
  const bad = ["-1", "1.5", "x", "", "1e3", "99999999999999999999"];
  const statuses = await Promise.all(
    bad.map(
      async (since) =>
        (
          await fetch(`${hub.url}/v1/changes?since=${since}`, {
            headers: { authorization: `Bearer ${TOKEN}` },
          })
        ).status,
    ),
  );
  assert.deepEqual(
    statuses,
    bad.map(() => 400),
  );
});

test("unknown paths, wrong methods and oversized bodies are refused", async () => {
  assert.equal((await fetch(`${hub.url}/nope`)).status, 404);
  assert.equal((await fetch(`${hub.url}/v1/inbox`)).status, 405);
  assert.equal((await hub.post("x".repeat(1_100_000))).status, 413);
  assert.equal((await fetch(`${hub.url}/health`)).status, 200);
});

test("the page carries no data and locks scripts down", async () => {
  const reply = await fetch(hub.url);
  assert.match(reply.headers.get("content-type") ?? "", /text\/html/);
  assert.match(reply.headers.get("content-security-policy") ?? "", /default-src 'none'/);
  assert.doesNotMatch(await reply.text(), /\d{16}|example\.com/);
});

test("a character split across two network chunks survives", async () => {
  const body = Buffer.from(JSON.stringify(sentSave(5, "https://example.com/ñandú")));
  const cut = body.indexOf(Buffer.from("ñ")) + 1;
  const status = await new Promise<number>((resolve, reject) => {
    const outgoing = request(
      `${hub.url}/v1/inbox`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}`, "content-length": body.length },
      },
      (reply) => {
        reply.resume();
        resolve(reply.statusCode ?? 0);
      },
    );
    outgoing.once("error", reject);
    outgoing.write(body.subarray(0, cut));
    setTimeout(() => outgoing.end(body.subarray(cut)), 50);
  });
  assert.equal(status, 201);
  const { items } = await pageOf(await hub.changes());
  assert.equal(items.find((item) => item.id === idOf(5))?.url, "https://example.com/ñandú");
});
