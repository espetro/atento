import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

void describe("stylesheets", () => {
  void it("never size a container with its own container units, which would read the viewport", () => {
    let containers = 0;
    for (const file of globSync("src/web/**/*.css")) {
      for (const [, selector = "", body = ""] of readFileSync(file, "utf-8").matchAll(
        /([^{}]+)\{([^{}]*)\}/g,
      )) {
        if (!body.includes("container-type")) continue;
        containers++;
        assert.doesNotMatch(body, /\d(?:cq[whib]|cqmin|cqmax)\b/, `${file} ${selector.trim()}`);
      }
    }
    assert.ok(containers > 0, "found no container to check");
  });
});
