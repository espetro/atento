import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { parseSave } from "../src/domain/item.ts";
import { SqliteLibrary } from "../src/library/sqlite.ts";
import { sentSave, TempDir } from "./hub.ts";

type Call = { params: { name: string; arguments: Record<string, string> } };

/** Stands in for the gateway and Drive. `damage` makes it hand back something else than it was given. */
const fakeDrive = async (damage: boolean) => {
  const files: Buffer[] = [];
  const server = createServer((incoming, reply) => {
    let body = "";
    incoming.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    incoming.on("end", () => {
      const { params } = JSON.parse(body) as Call;
      let text = "";
      if (params.name === "google-create_drive_file") {
        files.push(Buffer.from(params.arguments["base64_content"] ?? "", "base64"));
        text = `Successfully created file (ID: file-${files.length - 1}) in folder`;
      } else {
        const file = files[Number(params.arguments["file_id"]?.slice(5))] ?? Buffer.alloc(0);
        const sent = damage ? file.subarray(1) : file;
        text = `File downloaded\n\nBase64 content (standard base64):\n${sent.toString("base64")}`;
      }
      reply.end(`data: ${JSON.stringify({ result: { content: [{ text }] } })}\n\n`);
    });
  });
  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done);
  });
  return {
    files,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    [Symbol.dispose]: () => {
      server.close();
    },
  };
};

const offsite = (directory: string, url: string): Promise<number | null> => {
  const child = spawn(process.execPath, ["scripts/offsite.ts", "--once"], {
    env: {
      PATH: process.env["PATH"],
      STASH_DATA_DIR: directory,
      STASH_MCP_URL: url,
      STASH_MCP_KEY: "k",
      STASH_DRIVE_FOLDER_ID: "folder",
      STASH_OFFSITE_HOURS: "0",
    },
    stdio: "ignore",
  });
  return new Promise((done) => {
    child.once("exit", done);
  });
};

const add = (directory: string, n: number): void => {
  using library = new SqliteLibrary(join(directory, "library.db"));
  const save = parseSave(sentSave(n));
  assert.ok(save !== null);
  library.save(save, 1);
};

test("a changed library is copied once, and the copy opens with everything in it", async () => {
  using directory = new TempDir();
  using drive = await fakeDrive(false);
  add(directory.path, 1);
  assert.equal(await offsite(directory.path, drive.url), 0);
  assert.equal(await offsite(directory.path, drive.url), 0);
  assert.equal(drive.files.length, 1);
  add(directory.path, 2);
  assert.equal(await offsite(directory.path, drive.url), 0);
  assert.equal(drive.files.length, 2);
  const copy = join(directory.path, "copy.db");
  writeFileSync(copy, gunzipSync(drive.files[1] ?? Buffer.alloc(0)));
  const db = new DatabaseSync(copy);
  assert.deepEqual({ ...db.prepare("select count(*) as n from items").get() }, { n: 2 });
  db.close();
});

test("a copy that comes back different is not counted, and is sent again", async () => {
  using directory = new TempDir();
  using drive = await fakeDrive(true);
  add(directory.path, 1);
  assert.equal(await offsite(directory.path, drive.url), 1);
  assert.equal(await offsite(directory.path, drive.url), 1);
  assert.equal(drive.files.length, 2);
});
