/** Compiles and signs the iPhone Shortcut (macOS only): node shortcut/build.ts */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { compile } from "./compile.ts";

const UNSIGNED = "bin/Stash.unsigned.shortcut";
const OUTPUT = "bin/Stash.shortcut";

mkdirSync("bin", { recursive: true });
writeFileSync(UNSIGNED, compile());
const signed = spawnSync("shortcuts", ["sign", "--input", UNSIGNED, "--output", OUTPUT], {
  encoding: "utf8",
});
if (signed.status !== 0) {
  console.error(`Signing failed: ${signed.error?.message ?? signed.stderr}`);
  process.exit(1);
}
console.log(`Wrote ${OUTPUT}`);
