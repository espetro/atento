/**
 * Keeps a copy of the library in Google Drive, through an MCP gateway that serves the Google Workspace tools.
 * Uses only Node, so the file can be copied next to the hub and run on its own. See "Backup" in AGENTS.md.
 * `--once` does one round and exits with 1 if it failed. Without it, it looks every hour.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import { gzipSync } from "node:zlib";

const need = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`Set ${name}.`);
  return value;
};

/** STASH_MCP_KEY holds the gateway key, or STASH_MCP_KEYCHAIN names its macOS Keychain entry. */
const key = (): string => {
  const service = process.env["STASH_MCP_KEYCHAIN"];
  if (service === undefined) return need("STASH_MCP_KEY");
  const found = spawnSync("security", ["find-generic-password", "-s", service, "-w"], {
    encoding: "utf8",
  });
  if (found.status !== 0) throw new Error(`No Keychain entry ${service}.`);
  return found.stdout.trim();
};

type Reply = {
  readonly result?: {
    readonly isError?: boolean;
    readonly content?: readonly { readonly text?: string }[];
  };
};

/** Calls one Google tool and returns its text. */
const tool = async (name: string, args: Record<string, string | boolean>): Promise<string> => {
  const response = await fetch(need("STASH_MCP_URL"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "x-bf-vk": key(),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: `google-${name}`, arguments: args },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  // A gateway may answer as plain JSON or as one server-sent event.
  const data = body.startsWith("{") ? body : (/^data:(.*)$/m.exec(body)?.[1] ?? "");
  const reply: Reply = JSON.parse(data);
  const { result } = reply;
  const text = result?.content?.map((part) => part.text ?? "").join("\n") ?? "";
  if (result === undefined || result.isError === true) {
    throw new Error(`${name} failed: ${text.slice(0, 300)}`);
  }
  return text;
};

const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

/** A consistent copy of the library, safe to take while the hub is writing. */
const snapshot = (database: string): Buffer => {
  const directory = mkdtempSync(join(tmpdir(), "stash-offsite-"));
  try {
    const copy = join(directory, "library.db");
    const db = new DatabaseSync(database, { readOnly: true });
    db.exec(`VACUUM INTO '${copy.replaceAll("'", "''")}'`);
    db.close();
    return gzipSync(readFileSync(copy));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

const upload = async (data: Buffer, name: string): Promise<void> => {
  const created = await tool("create_drive_file", {
    file_name: name,
    folder_id: need("STASH_DRIVE_FOLDER_ID"),
    base64_content: data.toString("base64"),
    base64_sha256: sha256(data),
    content_mime_type: "application/gzip",
    mime_type: "application/gzip",
  });
  const id = /\(ID: ([\w-]+)\)/.exec(created)?.[1];
  if (id === undefined) throw new Error("Drive did not give the new file an ID.");
  // Believe the backup only after reading it back.
  const read = await tool("get_drive_file_download_url", { file_id: id, return_base64: true });
  const returned = /Base64 content[^\n]*:\s*([A-Za-z0-9+/=]+)/.exec(read)?.[1] ?? "";
  if (sha256(Buffer.from(returned, "base64")) !== sha256(data)) {
    throw new Error(`${name} in Drive is not what was sent.`);
  }
};

/** Uploads when the library changed and the last copy is old enough. */
const round = async (): Promise<void> => {
  const directory = need("STASH_DATA_DIR");
  const statePath = join(directory, "offsite.json");
  const state: { sha: string; at: number } = existsSync(statePath)
    ? JSON.parse(readFileSync(statePath, "utf8"))
    : { sha: "", at: 0 };
  const hours = Number(process.env["STASH_OFFSITE_HOURS"] ?? "6");
  if (!(Date.now() - state.at >= hours * 3_600_000)) return;
  const data = snapshot(join(directory, "library.db"));
  if (sha256(data) === state.sha) return;
  // Count the attempt first: a failing upload must not leave a new file in Drive every hour.
  writeFileSync(statePath, JSON.stringify({ sha: state.sha, at: Date.now() }));
  const name = `library-${new Date().toISOString().replaceAll(":", "-")}.db.gz`;
  await upload(data, name);
  writeFileSync(statePath, JSON.stringify({ sha: sha256(data), at: Date.now() }));
  console.log(`Copied ${name} to Drive (${data.length} bytes), and read it back.`);
};

if (process.argv.includes("--once")) {
  await round();
} else {
  for (;;) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one round at a time
      await round();
    } catch (error) {
      console.error(new Date().toISOString(), error instanceof Error ? error.message : error);
    }
    // oxlint-disable-next-line no-await-in-loop
    await wait(3_600_000);
  }
}
