import assert from "node:assert/strict";
import { test } from "node:test";
import { isLookup } from "../src/domain/item.ts";
import { sentSave, startHub, TempDir } from "./hub.ts";

test("searches, sign-ins and mail are lookups; pages with content are not", () => {
  for (const link of [
    "https://www.google.com/search?q=a",
    "https://duckduckgo.com/?q=a",
    "https://m.youtube.com/results?search_query=a",
    "https://x.com/search?q=a",
    "https://www.amazon.es/s?k=a",
    "https://poczta.wp.pl/login/login.html",
    "https://www.linkedin.com/authwall?trk=a",
    "https://mail.google.com/mail/u/0",
  ]) {
    assert.ok(isLookup(link), link);
  }
  for (const link of [
    "https://x.com/someone/status/1?s=20",
    "https://www.youtube.com/watch?v=a",
    "https://www.amazon.es/name/dp/B0?k=a&keywords=b",
    "https://scholar.google.com/citations?user=a",
    "https://www.instagram.com/reel/a/",
    "https://example.com/blog/signing-in",
  ]) {
    assert.ok(!isLookup(link), link);
  }
});

test("the hub flags lookups and nothing else", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await hub.post(sentSave(1, "https://www.google.com/search?q=a"));
  await hub.post(sentSave(2));
  const page: { items: { lookup?: boolean }[] } = JSON.parse(await (await hub.changes()).text());
  assert.deepEqual(
    page.items.map((item) => item.lookup),
    [true, undefined],
  );
});
