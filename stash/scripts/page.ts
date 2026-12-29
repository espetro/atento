/**
 * Puts src/web into src/http/assets.ts, so the compiled hub carries its page. Node strips the types,
 * which leaves a plain script. `--check` fails when the file is out of date.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const OUTPUT = "src/http/assets.ts";

const script = stripTypeScriptTypes(readFileSync("src/web/triage.ts", "utf8"));
const style = readFileSync("src/web/triage.css", "utf8");
if (/<\/(script|style)/i.test(script + style)) throw new Error("The page would end early.");

const source = `// Written by scripts/page.ts from src/web. Edit those and run pnpm page, never this file.
export const SCRIPT =
  ${JSON.stringify(script)};
export const STYLE =
  ${JSON.stringify(style)};
`;
const formatted = spawnSync("node_modules/.bin/oxfmt", ["--stdin-filepath", OUTPUT], {
  encoding: "utf8",
  input: source,
});
if (formatted.status !== 0) throw new Error(formatted.stderr);
const code = formatted.stdout;
if (!process.argv.includes("--check")) {
  writeFileSync(OUTPUT, code);
} else if (readFileSync(OUTPUT, "utf8") !== code) {
  console.error(`${OUTPUT} does not match src/web: run pnpm page`);
  process.exit(1);
}
