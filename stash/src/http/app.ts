import { createHash, timingSafeEqual } from "node:crypto";
import { createRouter } from "@chttp/router";
import type { App, CtxCore } from "@chttp/router";
import * as v from "valibot";
import {
  Edit,
  embedOf,
  isLookup,
  ItemId,
  PageEvent,
  parseSave,
  Preview,
  Revision,
} from "../domain/item.ts";
import type { Item } from "../domain/item.ts";
import { Decision, editFor, planDay, THEMES, themeOf } from "../domain/review.ts";
import type { Library, Shots } from "../domain/library.ts";
import { PAGE, PAGE_POLICY } from "./page.ts";

const PAGE_SIZE = 200;
const SEARCH_SIZE = 500;
const Shown = v.object({ ids: v.array(ItemId) });
const Log = v.object({
  session: v.pipe(v.string(), v.maxLength(40)),
  events: v.pipe(v.array(PageEvent), v.maxLength(100)),
});

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Adds what is worked out from the address and so is never stored. */
const describe = (item: Item): object =>
  Object.assign(
    { lookup: isLookup(item.url), embed: embedOf(item.url), theme: themeOf(item.url) },
    item,
  );

export type AppOptions = {
  readonly library: Library;
  readonly shots: Shots;
  readonly token: string;
  readonly now: () => number;
  /** How many decisions a day asks for. */
  readonly quota: number;
};

export const createApp = (options: AppOptions): App => {
  const { library, shots, token, now, quota } = options;
  if (token.length < 32) throw new Error("The access token must be at least 32 characters.");
  const expected = digest(`Bearer ${token}`);
  const app = createRouter();

  /** A refusal is part of the story of a fault. Requests without the token are not recorded. */
  const refuse = (c: CtxCore, status: number, error: string): CtxCore => {
    if (status !== 401 && status !== 404) {
      const detail = `${status} ${c.req.path}: ${error}`;
      library.note([{ at: now(), source: "hub", kind: "refused", itemId: null, detail }]);
    }
    return c.status(status).json({ error });
  };

  // The router also sends "method not allowed" this way, which is not a fault.
  app.onError((error: unknown, c: CtxCore) => {
    if (error instanceof Error && "allow" in error && typeof error.allow === "string") {
      c.header("allow", error.allow);
      c.status(405).json({ error: "method not allowed" });
      return;
    }
    const detail = `${c.req.path}: ${error instanceof Error ? error.stack : String(error)}`;
    console.error(detail);
    try {
      library.note([{ at: now(), source: "hub", kind: "error", itemId: null, detail }]);
    } catch {
      // The library may be what failed. The line above is then the only record.
    }
    c.status(500).json({ error: "the hub failed" });
  });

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
    return c.json({ items: page.items.map(describe), next: page.next, more: page.more });
  });

  app.post("/v1/edit", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const edit = v.safeParse(Edit, parseJson(c.req.body()));
    if (!edit.success) return refuse(c, 400, "expected an id and what to change");
    const item = library.edit(edit.output, now());
    return item === null ? refuse(c, 404, "no such item") : c.json(describe(item));
  });

  // The review flow. Any client can run a day with these two calls, and undo with /v1/edit.
  app.get("/v1/deck", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const since = c.req.query("since") ?? "";
    if (!/^\d{1,15}$/.test(since)) return refuse(c, 400, "since must be the start of your day");
    const asked = c.req.query("theme") ?? "";
    const theme = THEMES.find((each) => each === asked) ?? null;
    if (asked !== "" && theme === null) return refuse(c, 400, "no such theme");
    const more = c.req.query("more") === "1";
    const day = planDay(library.forReview(Number(since)), {
      now: now(),
      since: Number(since),
      quota,
      theme,
      more,
    });
    c.header("cache-control", "no-store");
    return c.json({ ...day, items: day.items.map(describe) });
  });

  app.post("/v1/decide", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const decision = v.safeParse(Decision, parseJson(c.req.body()));
    if (!decision.success) return refuse(c, 400, "expected an id and a verdict");
    const before = library.find(decision.output.id);
    if (before === null) return refuse(c, 404, "no such item");
    const { edit, back } = editFor(before, decision.output.verdict, now());
    const item = library.edit(edit, now());
    return item === null ? refuse(c, 404, "no such item") : c.json({ item: describe(item), back });
  });

  app.post("/v1/shown", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const shown = v.safeParse(Shown, parseJson(c.req.body()));
    if (!shown.success) return refuse(c, 400, "expected ids");
    library.shown(shown.output.ids, now());
    return c.json({ ok: true });
  });

  // Screenshots are written first, so that an item never claims ones that are not there.
  app.post("/v1/preview", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const preview = v.safeParse(Preview, parseJson(c.req.body()));
    if (!preview.success) return refuse(c, 400, "expected an id and what was found");
    const { id, error } = preview.output;
    shots.write(id, preview.output.shots);
    if (!library.unpacked(preview.output, now())) return refuse(c, 404, "no such item");
    if (error !== undefined) {
      library.note([
        { at: now(), source: "hub", kind: "unpack.failed", itemId: id, detail: error },
      ]);
    }
    return c.json({ ok: true });
  });

  app.get("/v1/shots", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const id = v.safeParse(ItemId, c.req.query("id"));
    if (!id.success) return refuse(c, 400, "expected an id");
    c.header("cache-control", "no-store");
    return c.json({ shots: shots.read(id.output) });
  });

  app.get("/v1/search", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const words = c.req.query("q") ?? "";
    if (words.length > 200) return refuse(c, 400, "q is too long");
    c.header("cache-control", "no-store");
    return c.json({ hits: library.search(words, SEARCH_SIZE) });
  });

  app.post("/v1/log", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const log = v.safeParse(Log, parseJson(c.req.body()));
    if (!log.success) return refuse(c, 400, "expected a session and events");
    library.note(
      log.output.events.map((event) => ({
        at: event.at,
        source: "page" as const,
        kind: event.kind,
        itemId: event.itemId ?? null,
        detail: `${log.output.session} ${event.detail}`,
      })),
    );
    return c.json({ ok: true });
  });

  app.get("/v1/events", (c: CtxCore) => {
    if (!authorised(c)) return refuse(c, 401, "unauthorised");
    const since = c.req.query("since") ?? "0";
    if (!/^\d{1,15}$/.test(since)) return refuse(c, 400, "since must be a number");
    c.header("cache-control", "no-store");
    const events = library.events(Number(since), PAGE_SIZE);
    return c.json({ events, next: events.at(-1)?.seq ?? Number(since) });
  });

  app.notFound((c: CtxCore) => refuse(c, 404, "not found"));
  return app;
};
