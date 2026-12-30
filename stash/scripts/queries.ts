/**
 * Turns src/library/queries/*.sql into the typed functions in src/library/queries.ts.
 * Reylo checks each query against a database made by our own migrations and works out its types. We write
 * plain node:sqlite calls from that, because Reylo's own run-time code does not compile with scriptc.
 * `--check` fails when the file is out of date.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as v from "valibot";
import { migrate } from "../src/library/schema.ts";

const SOURCE = "src/library/queries";
const OUTPUT = "src/library/queries.ts";

/** A type missing here stops the script: add it together with its check in src/library/columns.ts. */
const KINDS = {
  string: { type: "string", check: "asText" },
  integer: { type: "number", check: "asInteger" },
} as const;
const Field = v.object({
  name: v.string(),
  type: v.object({ kind: v.picklist(["string", "integer"]) }),
  nullable: v.optional(v.boolean()),
});
type Field = v.InferOutput<typeof Field>;
const Query = v.object({
  file: v.string(),
  sql: v.string(),
  params: v.array(Field),
  result: v.object({
    cardinality: v.picklist(["none", "one", "at_most_one", "many"]),
    columns: v.array(Field),
  }),
});
type Query = v.InferOutput<typeof Query>;

const run = (command: string, args: readonly string[], input = ""): string => {
  const done = spawnSync(`node_modules/.bin/${command}`, args, { encoding: "utf8", input });
  if (done.status === 0) return done.stdout;
  console.error(done.error?.message ?? (done.stderr || done.stdout));
  process.exit(1);
};

const analyse = (): readonly Query[] => {
  const directory = mkdtempSync(join(tmpdir(), "stash-schema-"));
  try {
    const path = join(directory, "schema.db");
    const db = new DatabaseSync(path);
    migrate(db);
    db.close();
    const lines = run("reylo", ["analyze", SOURCE, "--format", "json", "--url", `sqlite:${path}`]);
    return lines
      .trim()
      .split("\n")
      .map((line) => v.parse(Query, JSON.parse(line)));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

const typeOf = ({ type, nullable }: Field): string =>
  `${KINDS[type.kind].type}${nullable === true ? " | null" : ""}`;
const shape = (fields: readonly Field[]): string =>
  `{ ${fields.map((field) => `readonly ${field.name}: ${typeOf(field)}`).join("; ")} }`;
const checkOf = ({ name, type, nullable }: Field): string => {
  const value = `row["${name}"]`;
  const checked = `${KINDS[type.kind].check}(${value})`;
  return `${name}: ${nullable === true ? `${value} === null ? null : ` : ""}${checked}`;
};

const render = ({ file, sql, params, result }: Query): string => {
  const name = basename(file, ".sql").replaceAll(/-(\w)/g, (_, letter: string) =>
    letter.toUpperCase(),
  );
  const Row = `${name.charAt(0).toUpperCase()}${name.slice(1)}Row`;
  const call = (method: string): string =>
    `db.prepare(${JSON.stringify(sql.trim())}).${method}(${params.map((p) => `params.${p.name}`).join(", ")})`;
  const head = (returns: string): string =>
    `export const ${name} = (db: DatabaseSync, params: ${shape(params)}): ${returns} =>`;
  if (result.cardinality === "none") {
    return `/** Returns how many rows changed. */\n${head("number")} Number(${call("run")}.changes);`;
  }
  const row = `{ ${result.columns.map(checkOf).join(", ")} }`;
  const type = `export type ${Row} = ${shape(result.columns)};`;
  if (result.cardinality === "many") {
    return `${type}\n${head(`${Row}[]`)} ${call("all")}.map((row) => (${row}));`;
  }
  const missing =
    result.cardinality === "one"
      ? 'throw new Error("A query that always has a row returned none.")'
      : "return null";
  const returns = result.cardinality === "one" ? Row : `${Row} | null`;
  return `${type}\n${head(returns)} { const row = ${call("get")}; if (row === undefined) ${missing}; return ${row}; };`;
};

const queries = analyse();
const checks = ["asInteger", "asText"].filter((check) =>
  queries.some(({ result }) => result.columns.some((c) => KINDS[c.type.kind].check === check)),
);
const code = run(
  "oxfmt",
  ["--stdin-filepath", OUTPUT],
  `// Written by scripts/queries.ts. Edit the .sql files and run pnpm queries, never this file.
import type { DatabaseSync } from "node:sqlite";
import { ${checks.join(", ")} } from "./columns.ts";

${queries.map(render).join("\n\n")}
`,
);
if (!process.argv.includes("--check")) {
  writeFileSync(OUTPUT, code);
} else if (readFileSync(OUTPUT, "utf8") !== code) {
  console.error(`${OUTPUT} does not match the .sql files: run pnpm queries`);
  process.exit(1);
}
