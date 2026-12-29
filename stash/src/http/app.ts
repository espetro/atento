import { createHash, timingSafeEqual } from "node:crypto";
import { createRouter } from "@chttp/router";
import type { App, CtxCore } from "@chttp/router";
import * as v from "valibot";
import { isLookup, parseSave, Revision } from "../domain/item.ts";
import type { Library } from "../domain/library.ts";
import { PAGE, PAGE_POLICY } from "./page.ts";

const PAGE_SIZE = 200;

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const refuse = (c: CtxCore, status: number, error: string): CtxCore =>
  c.status(status).json({ error });

export type AppOptions = {
  readonly library: Library;
  readonly token: string;
  readonly now: () => number;
};

export const createApp = (options: AppOptions): App => {
  const { library, token, now } = options;
  if (token.length < 32) throw new Error("The access token must be at least 32 characters.");
  const expected = digest(`Bearer ${token}`);
  const app = createRouter();

  const authorised = (c: CtxCore): boolean =>
    timingSafeEqual(digest(c.req.header("authorization") ?? ""), expected);

  app.get("/health", (c: CtxCore) => c.json({ ok: true }));

  app.get("/", (c: CtxCore) => {
    c.header("content-security-policy", PAGE_POLICY);
    c.header("referrer-policy", "no-referrer");
    return c.html(PAGE);
  });

  // "saved" appears only when it is safe for the sender to delete its copy.
  app.post("/v1/inbox", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const save = parseSave(parseJson(c.req.body()));
    if (save === null) return refuse(c, 400, "expected url, savedAt and suffix");
    const outcome = library.save(save, now());
    switch (outcome.kind) {
      case "stored":
        return c.status(201).json({ saved: save.id, revision: outcome.revision });
      case "duplicate":
        return c.json({ saved: save.id, revision: outcome.revision });
      case "conflict":
        return refuse(c, 409, "this id belongs to another link");
    }
  });

  // The phone's whole queue: a title line, then one save per line. Every line after the title is
  // either on disk and listed in "saved", or handed back word for word in "refused".
  app.post("/v1/queue", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const lines = c.req.body().split(/\r?\n/);
    if (!(lines[0] ?? "").startsWith("{")) lines.shift();
    const saved: string[] = [];
    let refused = "";
    for (const line of lines) {
      if (line.trim() === "") continue;
      const save = parseSave(parseJson(line));
      if (save !== null && library.save(save, now()).kind !== "conflict") {
        saved.push(save.id);
      } else {
        refused += `${line}\n`;
      }
    }
    return c.json(refused === "" ? { saved } : { saved, refused });
  });

  app.get("/v1/changes", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const since = c.req.query("since") ?? "0";
    const parsed = v.safeParse(Revision, /^\d{1,16}$/.test(since) ? Number(since) : -1);
    if (!parsed.success) return refuse(c, 400, "since must be a revision");
    const revision: Revision = parsed.output;
    c.header("cache-control", "no-store");
    const page = library.changesSince(revision, PAGE_SIZE);
    const items = page.items.map((item) =>
      isLookup(item.url) ? Object.assign({ lookup: true }, item) : item,
    );
    return c.json({ items, next: page.next, more: page.more });
  });

  app.notFound((c: CtxCore) => refuse(c, 404, "not found"));
  return app;
};
