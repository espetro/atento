/**
 * `pnpm check` is the inner loop: everything that answers in about a second, at once, silent on success.
 * `pnpm gate` adds what needs the compiled binary. Pre-push and CI run the gate.
 */
import { spawn } from "node:child_process";

type Task = {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly isTest?: boolean;
};

const seconds = (n: number): number => n * 1000;
/** Generous, so a slow machine passes, but a bug that loops forever still ends as a failure. */
const LIMIT = process.argv.includes("--gate") ? seconds(300) : seconds(30);

const bin = (name: string): string => `node_modules/.bin/${name}`;
const node = process.execPath;

const fast: readonly Task[] = [
  { name: "types", command: bin("tsc"), args: ["-p", "tsconfig.json"] },
  { name: "page types", command: bin("tsc"), args: ["-p", "tsconfig.web.json"] },
  { name: "page", command: node, args: ["scripts/page.ts", "--check"] },
  {
    name: "lint",
    command: bin("oxlint"),
    args: [
      "-c",
      ".oxlintrc.json",
      "--type-aware",
      "--deny-warnings",
      "src",
      "test",
      "scripts",
      "shortcut",
    ],
  },
  {
    name: "format",
    command: bin("oxfmt"),
    args: ["--check", "src", "test", "scripts", "shortcut"],
  },
  { name: "queries", command: node, args: ["scripts/queries.ts", "--check"] },
  { name: "tests", command: node, args: ["--test", "test/*.test.ts"], isTest: true },
];

const native: readonly Task[] = [
  { name: "build", command: bin("scriptc"), args: ["build", "src/main.ts", "-o", "bin/stash-hub"] },
  { name: "native coverage", command: node, args: ["scripts/native-coverage.ts"] },
];

const thorough: readonly Task[] = [
  {
    name: "tests on the binary",
    command: node,
    args: ["--test", "test/contract.test.ts", "test/durability.test.ts"],
    env: { STASH_HUB_BIN: `${process.cwd()}/bin/stash-hub` },
    isTest: true,
  },
  {
    name: "backup and restore",
    command: node,
    args: ["--test", "test/backup.gate.ts"],
    env: { STASH_HUB_BIN: `${process.cwd()}/bin/stash-hub` },
    isTest: true,
  },
  {
    name: "wider random tests",
    command: node,
    args: ["--test", "test/library.test.ts"],
    env: { STASH_EXPLORE: "1" },
    isTest: true,
  },
];

/** A test run that skips, or finds nothing to run, is not a pass. */
const testProblem = (output: string): string | null => {
  const count = (label: string): number =>
    Number(new RegExp(`^(?:ℹ|#) ${label} (\\d+)`, "m").exec(output)?.[1] ?? Number.NaN);
  if (!(count("pass") > 0)) return "no test ran";
  return count("skipped") + count("todo") === 0 ? null : "skipped or unfinished tests";
};

const run = (task: Task): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    const started = performance.now();
    const child = spawn(task.command, task.args, {
      env: { ...process.env, ...task.env },
      // Its own process group, so the time limit also ends the processes it started.
      detached: true,
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
    }, LIMIT);
    let output = "";
    const collect = (chunk: Buffer): void => {
      output += chunk.toString();
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.once("error", (error) => {
      output += error.message;
      resolve(false);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      const problem =
        code === 0
          ? task.isTest === true
            ? testProblem(output)
            : null
          : timedOut
            ? "timed out, probably an endless loop"
            : `exit ${code}`;
      const elapsed = ((performance.now() - started) / 1000).toFixed(1);
      console.log(`${problem === null ? "ok  " : "FAIL"} ${task.name} (${elapsed}s)`);
      if (problem !== null) console.log(`${problem}\n${output.trim()}\n`);
      resolve(problem === null);
    });
  });

const stage = async (tasks: readonly Task[]): Promise<void> => {
  const results = await Promise.all(tasks.map(run));
  if (results.includes(false)) process.exit(1);
};

await stage(fast);
if (process.argv.includes("--gate")) {
  await stage(native);
  await stage(thorough);
}
