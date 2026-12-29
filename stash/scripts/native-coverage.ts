/**
 * scriptc can build a program that contains statements it could not compile: each one throws when reached.
 * Our own code may contain none. Ones inside packages must be listed in native-gaps.json, each checked by
 * hand to be unreachable from the hub.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as v from "valibot";

const BASELINE = "native-gaps.json";
const Report = v.object({
  success: v.boolean(),
  stats: v.object({ statementsTotal: v.number(), statementsStatic: v.number() }),
  diagnostics: v.array(
    v.object({
      code: v.string(),
      scope: v.string(),
      file: v.string(),
      line: v.number(),
      message: v.string(),
    }),
  ),
});

const result = spawnSync(
  "node_modules/.bin/scriptc",
  ["coverage", "src/main.ts", "--print=diagnostics"],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
);
const report = v.parse(Report, JSON.parse(result.stdout));
const gaps = report.diagnostics.filter((found) => found.scope === "deferred");
const describe = (gap: (typeof gaps)[number]): string => {
  const [, path = gap.file] = /.*\/node_modules\/(.*)$/.exec(gap.file) ?? [];
  return `${path}: ${gap.code} ${gap.message}`;
};
const own = gaps.filter((gap) => !gap.file.includes("/node_modules/"));
const inPackages = [...new Set(gaps.filter((gap) => !own.includes(gap)).map(describe))].toSorted();

const problems = own.map((gap) => `our code: ${gap.file}:${gap.line} ${gap.code} ${gap.message}`);
if (!report.success) problems.push("scriptc could not analyse the program");
if (report.stats.statementsStatic !== report.stats.statementsTotal) {
  problems.push(
    `${report.stats.statementsStatic} of ${report.stats.statementsTotal} statements compile statically`,
  );
}

if (process.argv.includes("--accept")) {
  writeFileSync(BASELINE, `${JSON.stringify(inPackages, null, 2)}\n`);
} else {
  const accepted = existsSync(BASELINE)
    ? v.parse(v.array(v.string()), JSON.parse(readFileSync(BASELINE, "utf8")))
    : [];
  problems.push(
    ...inPackages.filter((gap) => !accepted.includes(gap)).map((gap) => `new gap: ${gap}`),
  );
  problems.push(
    ...accepted
      .filter((gap) => !inPackages.includes(gap))
      .map((gap) => `gone, run pnpm gate:accept: ${gap}`),
  );
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
