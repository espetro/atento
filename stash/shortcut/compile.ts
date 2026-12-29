import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const run = (command: string, args: readonly string[], cwd?: string): string => {
  const done = spawnSync(command, args, { encoding: "utf8", cwd });
  if (done.status === 0) return done.stdout;
  throw new Error(`${command} failed: ${done.error?.message ?? done.stdout + done.stderr}`);
};

const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

/**
 * Compiles stash.cherri and returns the unsigned Shortcut as XML. Never pass --signing-server, which
 * uploads the Shortcut to someone else, or --derive-uuids, which gives every block the same ID.
 */
export const compile = (): string => {
  const cherri = process.env["STASH_CHERRI"] ?? run("mise", ["which", "cherri"]).trim();
  const directory = mkdtempSync(join(tmpdir(), "stash-shortcut-"));
  try {
    copyFileSync("shortcut/stash.cherri", join(directory, "stash.cherri"));
    run(cherri, ["stash.cherri", "--skip-sign", "--no-ansi"], directory);
    const xml = readFileSync(join(directory, "Stash_unsigned.shortcut"), "utf8");
    // Cherri 3.0.1 compiles both of these mistakes without a word, and the Shortcut then misbehaves.
    const groups = new Set(
      [...xml.matchAll(/<key>GroupingIdentifier<\/key>\s*<string>([^<]+)/g)].map((m) => m[1]),
    );
    const blocks = count(xml, /<key>WFControlFlowMode<\/key>\s*<integer>0</g);
    if (blocks === 0 || groups.size !== blocks) throw new Error("Blocks share an ID.");
    const comparisons = count(xml, /<key>WFCondition<\/key>\s*<integer>(?:8|99)</g);
    const values = count(xml, /<key>WFConditionalActionString<\/key>\s*<string>[^<]/g);
    if (comparisons !== values) throw new Error("A condition compares with nothing.");
    return xml;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};
