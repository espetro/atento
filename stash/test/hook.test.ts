import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { test } from "node:test";
import { TempDir } from "./hub.ts";

const hook = resolve("hooks/pre-push");
const zero = "0".repeat(40);

/** Runs the hook in a throwaway repository, with stand-ins that only report that the gate was started. */
const push = (ending: string): string => {
  using directory = new TempDir();
  const stash = join(directory.path, "stash");
  const bin = join(directory.path, "bin");
  mkdirSync(stash);
  mkdirSync(bin);
  writeFileSync(join(stash, "package.json"), "{}");
  for (const name of ["pnpm", "coordinate"]) {
    writeFileSync(join(bin, name), "#!/bin/sh\necho gate started\n");
    chmodSync(join(bin, name), 0o755);
  }
  // A push can run these tests, and git then points GIT_DIR at the real repository.
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  env["PATH"] = `${bin}${delimiter}${env["PATH"] ?? ""}`;
  const git = (...args: readonly string[]): string => {
    const done = spawnSync("git", args, { cwd: directory.path, env, encoding: "utf8" });
    assert.equal(done.status, 0, done.stderr);
    return done.stdout.trim();
  };
  git("init", "-q");
  git("add", "stash");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "t", "--no-verify");
  const head = git("rev-parse", "HEAD");
  const done = spawnSync("bash", [hook], {
    cwd: directory.path,
    env,
    input: `refs/heads/x ${head} refs/heads/x ${zero}${ending}`,
    encoding: "utf8",
  });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.trim();
};

test("a push that changes stash/ runs the gate", () => {
  assert.equal(push("\n"), "gate started");
});

test("it still does when the last line has no newline, as when another hook passes it on", () => {
  assert.equal(push(""), "gate started");
});
