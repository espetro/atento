import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type Config = {
  readonly host: string;
  readonly port: number;
  readonly databasePath: string;
  readonly shotsPath: string;
  readonly token: string;
  readonly quota: number;
};

const readPort = (text: string): number => {
  const port = Number(text);
  if (!/^\d{1,5}$/.test(text) || port > 65535) throw new Error("STASH_PORT must be a port number.");
  return port;
};

const readQuota = (text: string): number => {
  if (!/^[1-9]\d{0,3}$/.test(text)) throw new Error("STASH_DAILY_QUOTA must be a number from 1.");
  return Number(text);
};

/** Created on first start and readable only by its owner. */
const readToken = (path: string): string => {
  if (!existsSync(path)) {
    writeFileSync(path, `${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
  }
  return readFileSync(path, "utf8").trim();
};

export const loadConfig = (env: NodeJS.ProcessEnv): Config => {
  const directory = env["STASH_DATA_DIR"] ?? join(homedir(), ".local", "share", "stash");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return {
    // Loopback unless told otherwise: a private network or a reverse proxy goes in front.
    host: env["STASH_HOST"] ?? "127.0.0.1",
    port: readPort(env["STASH_PORT"] ?? "4780"),
    databasePath: join(directory, "library.db"),
    shotsPath: join(directory, "previews"),
    quota: readQuota(env["STASH_DAILY_QUOTA"] ?? "20"),
    token: env["STASH_TOKEN"] ?? readToken(join(directory, "token")),
  };
};
