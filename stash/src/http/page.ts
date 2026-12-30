import { createHash } from "node:crypto";
import { SCRIPT, STYLE } from "./assets.ts";
import { FACES } from "./fonts.ts";

const hash = (text: string): string =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

const CSS = FACES + STYLE;

export const PAGE_POLICY = `default-src 'none'; connect-src 'self'; script-src ${hash(SCRIPT)}; style-src ${hash(CSS)}; font-src data:; img-src data:; frame-src https:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`;

export const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" media="(prefers-color-scheme: light)" content="#ecebe7"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#111113"><meta name="apple-mobile-web-app-capable" content="yes"><link rel="icon" href="data:,"><title>Stash</title><style>${CSS}</style></head><body><script>${SCRIPT}</script></body></html>`;
