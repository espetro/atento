/**
 * Checks the checks: plants one known bug at a time in a throwaway copy and expects `pnpm check` to fail.
 * Add a line here whenever a bug gets past the checks. Too slow for the inner loop; CI runs it.
 */
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

type Mutant = {
  readonly bug: string;
  readonly file: string;
  readonly from: string;
  readonly to: string;
};

const MUTANTS: readonly Mutant[] = [
  {
    bug: "a reused id overwrites a link",
    file: "src/library/sqlite.ts",
    from: "DO NOTHING",
    to: "DO UPDATE SET url = excluded.url",
  },
  {
    bug: "paging repeats an item",
    file: "src/library/sqlite.ts",
    from: "revision > ?",
    to: "revision >= ?",
  },
  {
    bug: "paging stops early",
    file: "src/library/sqlite.ts",
    from: "rows.length > limit",
    to: "rows.length > limit + 5",
  },
  {
    bug: "saves are not kept on disk",
    file: "src/library/sqlite.ts",
    from: "new DatabaseSync(path)",
    to: 'new DatabaseSync(path === "" ? path : ":memory:")',
  },
  {
    bug: "a conflict is confirmed as saved",
    file: "src/http/app.ts",
    from: 'return refuse(c, 409, "this id belongs to another link")',
    to: "return c.json({ saved: save.id })",
  },
  {
    bug: "a conflict inside a queue is confirmed as saved",
    file: "src/http/app.ts",
    from: '.kind !== "conflict"',
    to: '.kind !== "never"',
  },
  {
    bug: "a refused line in a queue is lost",
    file: "src/http/app.ts",
    from: "refused += `${line}\\n`",
    to: 'refused += ""',
  },
  {
    bug: "any token is accepted",
    file: "src/http/app.ts",
    from: 'timingSafeEqual(digest(c.req.header("authorization") ?? ""), expected)',
    to: 'timingSafeEqual(expected, expected) && c.req.path !== ""',
  },
  {
    bug: "split characters are corrupted",
    file: "src/http/server.ts",
    from: 'Buffer.concat(chunks).toString("utf8")',
    to: 'chunks.map((part) => part.toString()).join("")',
  },
  {
    bug: "body size is not limited",
    file: "src/http/server.ts",
    from: "size <= MAX_BODY_BYTES",
    to: "size <= MAX_BODY_BYTES * 100",
  },
  {
    bug: "script links are accepted",
    file: "src/domain/item.ts",
    from: "|| !/^https?:\\/\\//i.test(text)",
    to: "",
  },
  {
    bug: "the token file is readable by others",
    file: "src/config.ts",
    from: "mode: 0o600",
    to: "mode: 0o644",
  },
  {
    bug: "the domain does I/O",
    file: "src/domain/item.ts",
    from: 'import * as v from "valibot";',
    to: 'import * as v from "valibot";\nimport { readFileSync } from "node:fs";\nexport const leak = readFileSync;',
  },
  {
    bug: "a test is skipped",
    file: "test/library.test.ts",
    from: 'test("a phone',
    to: 'test.skip("a phone',
  },
];

const attempt = async (mutant: Mutant): Promise<boolean> => {
  const copy = mkdtempSync(join(tmpdir(), "stash-mutant-"));
  try {
    for (const entry of [
      "src",
      "test",
      "scripts",
      "shortcut",
      "package.json",
      "tsconfig.json",
      ".oxlintrc.json",
      "native-gaps.json",
    ]) {
      cpSync(entry, join(copy, entry), { recursive: true });
    }
    symlinkSync(resolve("node_modules"), join(copy, "node_modules"));
    const target = join(copy, mutant.file);
    const source = readFileSync(target, "utf8");
    if (!source.includes(mutant.from)) {
      console.log(`STALE  ${mutant.bug}: update its line in scripts/mutants.ts`);
      return false;
    }
    writeFileSync(
      target,
      source.replace(mutant.from, () => mutant.to),
    );
    const child = spawn(process.execPath, ["scripts/check.ts"], { cwd: copy });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    const code = await new Promise<number | null>((done) => {
      child.once("close", done);
    });
    const by = [...output.matchAll(/^FAIL (.+?) \(/gm)].map((found) => found[1]).join(", ");
    console.log(code === 0 ? `MISSED ${mutant.bug}` : `caught ${mutant.bug} (${by})`);
    return code !== 0;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
};

const queue = MUTANTS.values();
let missed = 0;
const worker = async (): Promise<void> => {
  for (const mutant of queue) {
    // oxlint-disable-next-line no-await-in-loop -- three at a time, to leave the machine usable
    if (!(await attempt(mutant))) missed++;
  }
};
await Promise.all([worker(), worker(), worker()]);
if (missed > 0) process.exit(1);
