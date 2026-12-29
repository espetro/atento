import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sentSave, startHub, TempDir, TOKEN } from "./hub.ts";

const run = (directory: string, hub: string, args: string[]): Promise<string> => {
  const child = spawn(process.execPath, ["scripts/add-links.ts", ...args], {
    env: { PATH: process.env["PATH"], STASH_DATA_DIR: directory, STASH_HUB_URL: hub },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => {
    output += chunk.toString();
  });
  return new Promise((done) => {
    child.once("close", (code) => done(`${output}exit ${code}`));
  });
};

test("links are previewed, then added once each, in order", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  writeFileSync(join(directory.path, "token"), `${TOKEN}\n`);
  await hub.post(sentSave(1, "https://www.instagram.com/reel/a/?igsh=old"));
  // More than one batch, so that nothing is lost between them.
  const many = Array.from({ length: 1201 }, (_, n) => `https://example.com/${n}`);
  const file = join(directory.path, "links.txt");
  writeFileSync(
    file,
    [
      "A title",
      "https://instagram.com/reel/a?igsh=new",
      "https://www.google.com/search?q=stash",
      ...many,
      "https://example.com/0?utm_source=x",
    ].join("\n"),
  );

  assert.match(
    await run(directory.path, hub.url, [file]),
    /1202 to add[^]*lookups[^:]*: 1\n[^]*Nothing was written/,
  );
  assert.match(
    await run(directory.path, hub.url, [file, "--write"]),
    /Added 1202 of 1202\.\nexit 0/,
  );
  assert.match(await run(directory.path, hub.url, [file, "--write"]), /0 to add/);

  const urls: string[] = [];
  for (let since = 0, more = true; more;) {
    // oxlint-disable-next-line no-await-in-loop -- paging
    const page: { items: { url: string }[]; next: number; more: boolean } = JSON.parse(
      // oxlint-disable-next-line no-await-in-loop
      await (await hub.changes(since)).text(),
    );
    urls.push(...page.items.map((item) => item.url));
    ({ next: since, more } = page);
  }
  assert.deepEqual(urls.slice(1), ["https://www.google.com/search?q=stash", ...many]);
});
