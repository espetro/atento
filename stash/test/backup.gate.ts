/** Part of `pnpm gate` only: it needs Litestream and takes a few seconds. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { idOf, sentSave, startHub, TempDir } from "./hub.ts";

const found = spawnSync("mise", ["which", "litestream"], { encoding: "utf8" });
const litestream = found.stdout.trim();
const COUNT = 40;

test("a library restored from the backup has every save and carries on from there", async () => {
  assert.equal(found.status, 0, `Run mise install first. ${found.stderr}`);
  using original = new TempDir();
  using backup = new TempDir();
  using restored = new TempDir();
  const env = {
    ...process.env,
    STASH_DATA_DIR: original.path,
    STASH_BACKUP: `file://${join(backup.path, "library")}`,
  };
  const copy = join(restored.path, "library.db");
  const library = join(original.path, "library.db");
  const readCopy = async (): Promise<string[]> => {
    // The last look leaves a journal behind, which does not belong to the next copy.
    for (const suffix of ["", "-wal", "-shm"]) rmSync(`${copy}${suffix}`, { force: true });
    spawnSync(litestream, ["restore", "-config", "litestream.yml", "-o", copy, library], { env });
    if (!existsSync(copy)) return [];
    await using hub = await startHub(restored.path);
    const page = (await (await hub.changes()).json()) as { items: { id: string }[] };
    return page.items.map((item) => item.id);
  };

  {
    await using hub = await startHub(original.path);
    const backingUp = spawn(litestream, ["replicate", "-config", "litestream.yml"], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    for (const stream of [backingUp.stdout, backingUp.stderr]) {
      stream.on("data", (chunk: Buffer) => {
        log += chunk.toString();
      });
    }
    try {
      for (let n = 0; n < COUNT; n++) {
        // oxlint-disable-next-line no-await-in-loop -- one at a time, so the order is known
        assert.equal((await hub.post(sentSave(n))).status, 201);
      }
      // The backup is promised within seconds, not at once, and a busy machine takes longer.
      const deadline = Date.now() + 30_000;
      // oxlint-disable-next-line no-await-in-loop -- looking again is the point
      while ((await readCopy()).length < COUNT) {
        assert.ok(Date.now() < deadline, `The replica never caught up. Litestream said:\n${log}`);
        // oxlint-disable-next-line no-await-in-loop
        await wait(500);
      }
    } finally {
      backingUp.kill("SIGKILL");
    }
  }

  assert.deepEqual(
    await readCopy(),
    Array.from({ length: COUNT }, (_, n) => idOf(n)),
  );
  await using hub = await startHub(restored.path);
  const next = (await (await hub.post(sentSave(COUNT))).json()) as { revision: number };
  assert.equal(next.revision, COUNT + 1);
});
