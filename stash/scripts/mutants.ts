/**
 * Checks the checks: plants one known bug at a time in a throwaway copy and expects `pnpm check` to fail.
 * Add a line here whenever a bug gets past the checks. Too slow for the inner loop; CI runs it.
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

type Mutant = {
  readonly bug: string;
  readonly file: string;
  readonly from: string;
  readonly to: string;
  /** Runs `pnpm queries` too, so that the tests have to catch it and not the out-of-date check. */
  readonly regenerate?: true;
};

const MUTANTS: readonly Mutant[] = [
  {
    bug: "a cover sizes its own box from the viewport, and its words vanish on a wide screen",
    file: "src/web/ui/cover.css",
    from: "padding: 9%;",
    to: "padding: 9cqw;",
  },
  {
    bug: "the proxy reaches this machine",
    file: "scripts/public-proxy.ts",
    from: '["127.0.0.0", 8],',
    to: '["127.0.0.0", 32],',
  },
  {
    bug: "a name is checked but not every address it has",
    file: "scripts/public-proxy.ts",
    from: 'return isIP(address) === 6 && global6.check(address, "ipv6");',
    to: "return isIP(address) === 6;",
  },
  {
    bug: "a link that unsubscribes is opened",
    file: "src/domain/item.ts",
    from: "if (acts.test(url.pathname)) return true;",
    to: "if (acts.test(url.host)) return true;",
  },
  {
    bug: "what unpacking found is not sent to other devices",
    file: "src/library/queries/set-preview.sql",
    from: "gone = :gone, revision = (select last_revision + 1 from history)",
    to: "gone = :gone",
    regenerate: true,
  },
  {
    bug: "typed words are read as search syntax",
    file: "src/library/sqlite.ts",
    from: `.map((word) => \`"\${word.replaceAll('"', '""')}"*\`)`,
    to: ".map((word) => word)",
  },
  {
    bug: "an edit leaves the search index as it was",
    file: "src/library/schema.ts",
    from: "UPDATE OF url, title, tags, note, page_title, page_description ON items",
    to: "UPDATE OF url ON items",
    regenerate: true,
  },
  {
    bug: "the page's words are not indexed",
    file: "src/library/sqlite.ts",
    from: "setPageText(this.#db, { id: preview.id, text: preview.text });",
    to: 'setPageText(this.#db, { id: preview.id, text: "" });',
  },
  {
    bug: "a change is missing from the log",
    file: "src/library/schema.ts",
    from: "END`,\n];",
    to: "END;\n   DROP TRIGGER events_update`,\n];",
  },
  {
    bug: "the log forgets the state before",
    file: "src/library/sqlite.ts",
    from: "  ...rest,\n",
    to: "  ...rest,\n  before: null,\n",
  },
  {
    bug: "replay ignores where to stop",
    file: "src/library/replay.ts",
    from: ".all(until)",
    to: ".all(until + Number.MAX_SAFE_INTEGER - until)",
  },
  {
    bug: "refusals are not logged",
    file: "src/http/app.ts",
    from: 'kind: "refused"',
    to: 'kind: "ignored"',
  },
  {
    bug: "crashes are not logged",
    file: "src/http/app.ts",
    from: 'kind: "error", itemId: null',
    to: 'kind: "ignored", itemId: null',
  },
  {
    bug: "anyone can read the log",
    file: "src/http/app.ts",
    from: 'app.get("/v1/events", (c: CtxCore) => {\n    if (!authorised(c))',
    to: 'app.get("/v1/events", (c: CtxCore) => {\n    if (!authorised(c) && c.req.path === "")',
  },
  {
    bug: "a reused id overwrites a link",
    file: "src/library/queries/insert-item.sql",
    from: "do nothing",
    to: "do update set url = excluded.url",
    regenerate: true,
  },
  {
    bug: "paging repeats an item",
    file: "src/library/queries/changes-since.sql",
    from: "revision > :revision",
    to: "revision >= :revision",
    regenerate: true,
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
    bug: "a .sql file changes without its generated code",
    file: "src/library/queries/find-item.sql",
    from: "where id = :id",
    to: "where id = :id limit 1",
  },
  {
    bug: "a query names a column that does not exist",
    file: "src/library/queries/find-item.sql",
    from: "select url",
    to: "select urll",
  },
  {
    bug: "a revision is used twice after a deletion",
    file: "src/library/queries/insert-item.sql",
    from: "(select last_revision + 1 from history)",
    to: "(select coalesce(max(revision), 0) + 1 from items)",
    regenerate: true,
  },
  {
    bug: "stored items and retries get different ids",
    file: "src/library/schema.ts",
    from: "substr(id, -3)",
    to: "substr(id, 19, 3)",
  },
  {
    bug: "old saves lose their milliseconds",
    file: "src/domain/item.ts",
    from: ".${id.slice(14, 17)}",
    to: ".000",
  },
  {
    bug: "the Shortcut sends a field the hub does not know",
    file: "shortcut/stash.cherri",
    from: '\\"suffix\\"',
    to: '\\"sufix\\"',
  },
  {
    bug: "the Shortcut compares with nothing",
    file: "shortcut/stash.cherri",
    from: 'if sent contains "savedAt"',
    to: 'if sent contains "{"',
  },
  {
    bug: "a push skips the gate",
    file: "hooks/pre-push",
    from: ' || [ -n "${local_sha:-}" ]',
    to: "",
  },
  {
    bug: "a damaged copy in Drive counts as a backup",
    file: "scripts/offsite.ts",
    from: "!== sha256(data)) {",
    to: '=== "never") {',
  },
  {
    bug: "a triage decision is not sent to other devices",
    file: "src/library/queries/update-item.sql",
    from: "revision = (select",
    to: "revision = revision + 0 * (select",
    regenerate: true,
  },
  {
    bug: "the 14 days restart each time an item is shown",
    file: "src/library/queries/mark-shown.sql",
    from: "first_shown_at is null",
    to: "1",
    regenerate: true,
  },
  {
    bug: "the page changes without being rebuilt",
    file: "src/web/app/library.ts",
    from: "const BATCH = 40;",
    to: "const BATCH = 41;",
  },
  {
    bug: "search pages and dead links are dealt",
    file: "src/domain/review.ts",
    from: "open.filter((item) => !isSetAside(item))",
    to: "open.filter(() => true)",
  },
  {
    bug: "a day asks for more than the quota",
    file: "src/domain/review.ts",
    from: "Math.max(0, ask.quota - done)",
    to: "DECK_SIZE",
  },
  {
    bug: "not now comes back at once",
    file: "src/domain/review.ts",
    from: "laterUntil: now + LATER_MS",
    to: "laterUntil: 0",
  },
  {
    bug: "an undone decision still counts towards the day",
    file: "src/library/sqlite.ts",
    from: "undecided ? 0 : at",
    to: "at",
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

// The copies are not folders that mise trusts, so they get the path of the real one.
const cherri = spawnSync("mise", ["which", "cherri"], { encoding: "utf8" });
if (cherri.status !== 0) throw new Error(`Run mise install first. ${cherri.stderr}`);
const env = { ...process.env, STASH_CHERRI: cherri.stdout.trim() };

const attempt = async (mutant: Mutant): Promise<boolean> => {
  const copy = mkdtempSync(join(tmpdir(), "stash-mutant-"));
  try {
    for (const entry of [
      "src",
      "test",
      "scripts",
      "shortcut",
      "hooks",
      "package.json",
      "tsconfig.json",
      "tsconfig.web.json",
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
    if (mutant.regenerate === true) {
      const done = spawnSync(process.execPath, ["scripts/queries.ts"], { cwd: copy });
      if (done.status !== 0) throw new Error(`${mutant.bug}: pnpm queries failed`);
    }
    const child = spawn(process.execPath, ["scripts/check.ts"], { cwd: copy, env });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    const code = await new Promise<number | null>((done) => {
      child.once("close", done);
    });
    const by = [...output.matchAll(/^FAIL (.+?) \(/gm)].map((found) => found[1]).join(", ");
    if (mutant.from !== mutant.to) {
      console.log(code === 0 ? `MISSED ${mutant.bug}` : `caught ${mutant.bug} (${by})`);
    }
    return code !== 0;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
};

// A copy without any bug must pass, or every "caught" below means nothing.
if (await attempt({ bug: "no bug at all", file: "package.json", from: "{", to: "{" })) {
  console.log("BROKEN the copy fails without a bug: add the missing file to the list above");
  process.exit(1);
}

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
