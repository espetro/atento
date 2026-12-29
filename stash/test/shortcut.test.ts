import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSave } from "../src/domain/item.ts";
import { compile } from "../shortcut/compile.ts";

test("the line the Shortcut writes is a save the hub understands", () => {
  const line = [...compile().matchAll(/<string>([^<]*\uFFFC[^<]*suffix[^<]*)<\/string>/g)].map(
    (m) => m[1],
  );
  assert.equal(line.length, 1);
  // Shortcuts marks each value with U+FFFC: the queue so far, "{", the time, the suffix, the link.
  const values = [
    "",
    "{",
    "2026-12-29T14:59:27.002+01:00",
    "105",
    "https://example.com/a",
  ].values();
  const text = (line[0] ?? "")
    .replaceAll(/&#34;|&quot;/g, '"')
    .replaceAll(/&#x[aA];|&#10;/g, "\n")
    .replaceAll("\uFFFC", () => values.next().value ?? "too many values");
  assert.equal(values.next().done, true);
  assert.ok(text.endsWith("}\n"), "one line per link");
  assert.deepEqual(parseSave(JSON.parse(text)), {
    id: `${Date.UTC(2026, 11, 29, 13, 59, 27, 2)}105`,
    url: "https://example.com/a",
    savedAt: "2026-12-29T14:59:27.002+01:00",
  });
});
