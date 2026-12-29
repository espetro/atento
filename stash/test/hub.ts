import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const TOKEN = "test-token-that-is-long-enough-to-pass";

/** STASH_HUB_BIN runs the same tests against the compiled binary. */
const binary = process.env["STASH_HUB_BIN"];
const [command, args] = binary ? [binary, []] : [process.execPath, ["src/main.ts"]];

export class TempDir {
  readonly path = mkdtempSync(join(tmpdir(), "stash-test-"));
  [Symbol.dispose](): void {
    rmSync(this.path, { recursive: true, force: true });
  }
}

export type Hub = {
  readonly url: string;
  readonly post: (body: unknown) => Promise<Response>;
  readonly changes: (since?: number) => Promise<Response>;
  /** Resolves with the exit code, or null when a signal ended the process. */
  readonly stop: (signal: "SIGTERM" | "SIGKILL") => Promise<number | null>;
  readonly [Symbol.asyncDispose]: () => Promise<void>;
};

export const startHub = async (directory: string, token: string | null = TOKEN): Promise<Hub> => {
  const child = spawn(command, args, {
    env: {
      PATH: process.env["PATH"],
      HOME: directory,
      STASH_DATA_DIR: directory,
      STASH_PORT: "0",
      ...(token === null ? {} : { STASH_TOKEN: token }),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => resolve(code));
  });
  let output = "";
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`The hub did not start: ${output}`));
    }, 10_000);
    const read = (chunk: Buffer): void => {
      output += chunk.toString();
      const found = /listening on (http:\S+)/.exec(output)?.[1];
      if (!found) return;
      clearTimeout(timer);
      resolve(found);
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.once("error", reject);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`The hub exited with ${code}: ${output}`));
    });
  });
  const headers = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
  const stop: Hub["stop"] = (signal) => {
    child.kill(signal);
    return exited;
  };
  return {
    url,
    post: (body) =>
      fetch(`${url}/v1/inbox`, {
        method: "POST",
        headers,
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    changes: (since = 0) => fetch(`${url}/v1/changes?since=${since}`, { headers }),
    stop,
    [Symbol.asyncDispose]: async () => {
      await stop("SIGKILL");
    },
  };
};

const SAVED_AT = "2026-12-29T13:24:00.250+01:00";
/** What a phone sends for its nth link, up to 999. */
export const sentSave = (n: number, url = "https://example.com/a") => ({
  url,
  savedAt: SAVED_AT,
  suffix: String(n).padStart(3, "0"),
});
/** The ID the hub gives to `sentSave(n)`. */
export const idOf = (n: number): string => `${Date.parse(SAVED_AT)}${sentSave(n).suffix}`;
