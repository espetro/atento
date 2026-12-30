import assert from "node:assert/strict";
import { test } from "node:test";
import { idOf, sentSave, startHub, TempDir, TOKEN } from "./hub.ts";

const authorization = `Bearer ${TOKEN}`;

test("search finds words of the page, the note and the tags, and forgets what was replaced", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await hub.post(sentSave(1));
  await hub.post(sentSave(2));
  const send = (path: string, body: object) =>
    fetch(`${hub.url}${path}`, {
      method: "POST",
      headers: { authorization },
      body: JSON.stringify(body),
    });
  const search = async (words: string) => {
    const reply = await fetch(`${hub.url}/v1/search?q=${encodeURIComponent(words)}`, {
      headers: { authorization },
    });
    assert.equal(reply.status, 200, words);
    return ((await reply.json()) as { hits: { id: string; snippet: string }[] }).hits;
  };
  const ids = async (words: string) => (await search(words)).map((hit) => hit.id);
  const found = { title: "Guía", description: "", frames: false, shots: [] };

  await send("/v1/preview", { id: idOf(1), ...found, text: "Notes on durable execution" });
  assert.deepEqual(await ids("durab execution"), [idOf(1)]);
  assert.deepEqual(await ids("guia"), [idOf(1)]);
  assert.match((await search("durable"))[0]?.snippet ?? "", /durable execution/);
  assert.deepEqual(await ids("durable missing"), []);

  await send("/v1/edit", { id: idOf(2), note: "ask Ana", tags: "toread" });
  assert.deepEqual(await ids("ana toread"), [idOf(2)]);
  await send("/v1/edit", { id: idOf(2), note: "" });
  assert.deepEqual(await ids("ana"), []);
  // An edit keeps the page's words.
  await send("/v1/edit", { id: idOf(1), state: "kept" });
  assert.deepEqual(await ids("durable"), [idOf(1)]);

  // Nothing typed is read as query syntax.
  await Promise.all(['"', "a AND", "NEAR(", "text:x", "-", "*", "  "].map(search));
  assert.equal((await fetch(`${hub.url}/v1/search?q=durable`)).status, 401);
  assert.equal(
    (await fetch(`${hub.url}/v1/search?q=${"a".repeat(201)}`, { headers: { authorization } }))
      .status,
    400,
  );
});
