/** Writes the component gallery to tmp/design-system.html, to open straight from disk. */
import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const bundle = async (entry: string): Promise<string> => {
  const made = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    charset: "utf8",
    format: "iife",
    loader: { ".woff2": "dataurl" },
  });
  return made.outputFiles[0]?.text ?? "";
};

const script = await bundle("src/web/gallery.ts");
const style = await bundle("src/web/gallery.css");
mkdirSync("tmp", { recursive: true });
writeFileSync(
  "tmp/design-system.html",
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>Stash components</title><style>${style}</style></head><body><script>${script}</script></body></html>`,
);
console.log("tmp/design-system.html");
