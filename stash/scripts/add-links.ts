/**
 * Adds the links found in files to the library, through the hub. `pnpm add-links <file>...` only
 * shows what it would add; `--write` adds it. Links already in the library are left out, so running
 * it again is safe.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { isLookup } from "../src/domain/item.ts";

const BATCH = 500;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { write: { type: "boolean" } },
});
if (positionals.length === 0) throw new Error("Name at least one file with links in it.");

const hub = process.env["STASH_HUB_URL"] ?? "http://127.0.0.1:4780";
const directory = process.env["STASH_DATA_DIR"] ?? join(homedir(), ".local", "share", "stash");
const token = readFileSync(join(directory, "token"), "utf8").trim();
const authorization = `Bearer ${token}`;

const TRACKING = /^(utm_.*|fbclid|gclid|igsh|igshid|rcm|si)$/;

/** Two links with the same key are the same page. The link is still stored as it was written. */
const keyOf = (link: string): string => {
  const url = new URL(link);
  const host = url.hostname.replace(/^www\./, "");
  const onX = host === "x.com" || host === "twitter.com";
  for (const name of Array.from(url.searchParams.keys())) {
    if (TRACKING.test(name) || (onX && (name === "s" || name === "t")))
      url.searchParams.delete(name);
  }
  return `${host}${url.pathname.replace(/\/$/, "")}${url.search}${url.hash}`;
};

type Page = { items: { url: string }[]; next: number; more: boolean };

const stored = async (): Promise<Set<string>> => {
  const keys = new Set<string>();
  let since = 0;
  for (let more = true; more;) {
    // oxlint-disable-next-line no-await-in-loop -- each page says where the next one starts
    const reply = await fetch(`${hub}/v1/changes?since=${since}`, { headers: { authorization } });
    if (!reply.ok) throw new Error(`The hub answered ${reply.status}.`);
    // oxlint-disable-next-line no-await-in-loop
    const page: Page = JSON.parse(await reply.text());
    for (const item of page.items) keys.add(keyOf(item.url));
    ({ next: since, more } = page);
  }
  return keys;
};

const found = positionals
  .flatMap((file) => readFileSync(file, "utf8").match(/https?:\/\/[^\s<>"'\\]+/gi) ?? [])
  .filter((link) => URL.canParse(link));

const seen = await stored();
const fresh: string[] = [];
for (const link of found) {
  const key = keyOf(link);
  if (seen.has(key)) continue;
  seen.add(key);
  fresh.push(link);
}

console.log(`${found.length} links found, ${fresh.length} to add.`);
console.log(`Left out, already there or repeated: ${found.length - fresh.length}`);
console.log(
  `Of those to add, lookups (ranked low, never enriched): ${fresh.filter(isLookup).length}`,
);

if (values.write === true) {
  const start = Date.now();
  // Numbered, not random: one millisecond holds 1000 IDs, and the order of the files is kept.
  const lines = fresh.map((url, n) =>
    JSON.stringify({
      url,
      savedAt: new Date(start + Math.floor(n / 1000)).toISOString(),
      suffix: String(n % 1000).padStart(3, "0"),
    }),
  );
  let added = 0;
  for (let i = 0; i < lines.length; i += BATCH) {
    // oxlint-disable-next-line no-await-in-loop -- one batch at a time keeps the order
    const reply = await fetch(`${hub}/v1/queue`, {
      method: "POST",
      headers: { authorization },
      body: `Imported links:\n${lines.slice(i, i + BATCH).join("\n")}\n`,
    });
    // oxlint-disable-next-line no-await-in-loop
    const answer = await reply.text();
    const result: { saved?: string[]; refused?: string } = reply.ok ? JSON.parse(answer) : {};
    added += result.saved?.length ?? 0;
    if (result.saved === undefined || result.refused !== undefined) break;
  }
  console.log(`Added ${added} of ${fresh.length}.`);
  if (added !== fresh.length) process.exitCode = 1;
} else {
  console.log("Nothing was written. Add --write to add them.");
}
