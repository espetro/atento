/**
 * Bundles src/web into src/http, so the compiled hub carries its page. `--check` fails when the
 * written files are out of date. The fonts get a file of their own, which seldom changes.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const bundle = async (entry: string): Promise<string> => {
  const made = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    charset: "utf8",
    format: "iife",
    legalComments: "none",
    loader: { ".woff2": "dataurl" },
    logLevel: "silent",
  });
  return made.outputFiles[0]?.text ?? "";
};

const script = await bundle("src/web/app/main.ts");
const css = await bundle("src/web/ui/index.css");
// The faces hold the font files; everything else is the design system.
const faces = (css.match(/@font-face \{[^}]*\}\n?/g) ?? []).join("");
const style = css.replaceAll(/@font-face \{[^}]*\}\n?/g, "");
if (/<\/(script|style)/i.test(script + css)) throw new Error("The page would end early.");

const header =
  "// Written by scripts/page.ts from src/web. Edit those and run pnpm page, never this.\n";
const files: readonly (readonly [string, string])[] = [
  [
    "src/http/assets.ts",
    `export const SCRIPT =\n  ${JSON.stringify(script)};\nexport const STYLE =\n  ${JSON.stringify(style)};\n`,
  ],
  ["src/http/fonts.ts", `export const FACES =\n  ${JSON.stringify(faces)};\n`],
];
let stale = false;
for (const [output, source] of files) {
  const formatted = spawnSync("node_modules/.bin/oxfmt", ["--stdin-filepath", output], {
    encoding: "utf8",
    input: header + source,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (formatted.status !== 0) throw new Error(formatted.stderr);
  if (!process.argv.includes("--check")) {
    writeFileSync(output, formatted.stdout);
  } else if (readFileSync(output, "utf8") !== formatted.stdout) {
    console.error(`${output} does not match src/web: run pnpm page`);
    stale = true;
  }
}
if (stale) process.exit(1);
