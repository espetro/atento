/** One link in full, with the ones before and after it at the sides. */
import type { Verdict } from "../../domain/review.ts";
import { button, chip } from "../ui/button.ts";
import { cover, shot } from "../ui/cover.ts";
import { h } from "../ui/dom.ts";
import { field } from "../ui/field.ts";
import { sheet } from "../ui/sheet.ts";
import { verdicts } from "../ui/verdicts.ts";
import { record } from "./api.ts";
import type { Entry } from "./api.ts";
import type { App, Layer, Look } from "./context.ts";
import { picture, shotsOf } from "./media.ts";
import {
  about,
  change,
  commonTags,
  decide,
  faceOf,
  hostOf,
  items,
  nameOf,
  offer,
  tagsOf,
  undo,
} from "./store.ts";
import type { Fields } from "./store.ts";
import { THEME_NAMES } from "./words.ts";

const STATE_NAMES = { inbox: "To review", kept: "Kept", discarded: "In trash" } as const;
const DONE: Record<Verdict, string> = {
  keep: "Kept.",
  discard: "Discarded.",
  later: "Back in three days.",
  hand: "Handed off.",
};

const frame = (item: Entry, address: string, permissions: string[]): HTMLIFrameElement => {
  const made = h("iframe", { attrs: { title: `Preview from ${hostOf(item.url)}` } });
  made.sandbox.add(...permissions);
  // YouTube refuses to play without knowing the site that frames it. The others get nothing.
  made.referrerPolicy = address.startsWith("https://www.youtube-nocookie.com/")
    ? "strict-origin-when-cross-origin"
    : "no-referrer";
  made.src = address;
  return made;
};

/** The site's own embed, the screenshots, or a cover. */
const media = (item: Entry): HTMLElement => {
  const box = h("div", { class: "detail-media" });
  if (item.embed !== null) {
    box.append(frame(item, item.embed, ["allow-scripts", "allow-same-origin", "allow-popups"]));
    return box;
  }
  box.append(cover(faceOf(item)));
  void shotsOf(item).then((found) => {
    // The live page may have been opened while these were on the way.
    if (found.length === 0 || box.querySelector("iframe") !== null) return null;
    box.replaceChildren(
      ...found.map((data, n) => shot(data, `Screenshot ${n + 1} of ${hostOf(item.url)}`)),
    );
    return null;
  });
  return box;
};

export const openInBrowser = (item: Entry): void => {
  if (!/^https?:/i.test(item.url)) return;
  record("action", "open", item.id);
  window.open(item.url, "_blank", "noopener,noreferrer");
};

export const detail = (app: App, look: Look): Layer => {
  const { ids, found } = look;
  let at = look.at;
  const view = sheet({ close: app.close, step: (by) => step(by) });
  const current = (): Entry | undefined => items.get(ids[at] ?? "");

  /** What has been typed and not yet saved. */
  let unsaved: (() => Promise<void>) | null = null;
  const save = async (): Promise<void> => {
    const work = unsaved;
    unsaved = null;
    await work?.();
  };
  const edit = async (item: Entry, fields: Fields): Promise<boolean> => {
    try {
      await change(item.id, fields);
      return true;
    } catch (error) {
      record("error", `save failed: ${String(error)}`, item.id);
      app.say(`Not saved. ${String(error)}`);
      return false;
    }
  };

  const tags = (item: Entry): HTMLElement => {
    const own = tagsOf(item.tags);
    return h(
      "div",
      { class: "chips", label: "Tags", attrs: { role: "group" } },
      ...commonTags().map((tag) => chip(tag, own.includes(tag), () => void toggle(tag))),
    );
  };

  const toggle = async (tag: string): Promise<void> => {
    await save();
    const item = current();
    if (item === undefined) return;
    const own = tagsOf(item.tags);
    const had = own.includes(tag);
    const next = (had ? own.filter((other) => other !== tag) : [...own, tag]).join(", ");
    if (next.length > 500) return app.say("Too many tags.");
    record("action", `${had ? "remove" : "add"} tag ${tag}`, item.id);
    try {
      await change(item.id, { tags: next }, { tags: item.tags });
      render();
      app.say(had ? `Removed ${tag}.` : `Tagged ${tag}.`, () => void revert());
    } catch (error) {
      record("error", `tag not saved: ${String(error)}`, item.id);
      app.say(`Not saved. ${String(error)}`);
    }
  };

  const form = (item: Entry): HTMLElement => {
    const title = h("input", { attrs: { maxlength: "500", autocomplete: "off" } });
    const labels = h("input", { attrs: { maxlength: "500", autocomplete: "off" } });
    const note = h("textarea", { attrs: { maxlength: "20000" } });
    title.value = item.title;
    labels.value = item.tags;
    note.value = item.note;
    const made = h(
      "form",
      { class: "detail-form" },
      field("Title", title),
      field("Tags, comma separated", labels),
      field("Note", note),
    );
    const write = async (): Promise<void> => {
      const fields = { title: title.value, tags: labels.value, note: note.value };
      if (await edit(item, fields)) app.say("Saved.");
    };
    made.addEventListener("input", () => {
      unsaved = write;
    });
    made.addEventListener("change", () => void save());
    made.addEventListener("submit", (event) => {
      event.preventDefault();
      void save();
    });
    return made;
  };

  const content = (item: Entry): HTMLElement[] => {
    const box = media(item);
    const link = h("a", { class: "detail-address quiet" }, item.url);
    if (/^https?:/i.test(item.url)) link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const actions = h(
      "div",
      { class: "detail-actions" },
      button("Open in browser ↗", () => openInBrowser(item)),
    );
    // A saved link is never framed if it is this hub's own, which could read the token.
    if (item.embed === null && item.frames && new URL(item.url).origin !== location.origin) {
      const live = button("Open preview", () => {
        record("action", "open preview", item.id);
        box.replaceChildren(frame(item, item.url, ["allow-scripts", "allow-same-origin"]));
        live.remove();
      });
      actions.append(live);
    }
    if (item.state !== "inbox") {
      actions.append(
        button("Review again", () => {
          record("action", "back to review", item.id);
          void change(
            item.id,
            { state: "inbox", laterUntil: 0 },
            { state: item.state, laterUntil: item.laterUntil },
          ).then(() => {
            render();
            app.say("Back in review.", () => void revert());
            return null;
          });
        }),
      );
    }
    const saved = new Date(item.savedAt).toLocaleDateString(undefined, {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    const match = found?.get(item.id);
    const text = h(
      "div",
      { class: "detail-text" },
      h(
        "p",
        { class: "detail-meta quiet" },
        h("span", {}, hostOf(item.url)),
        h("span", {}, THEME_NAMES[item.theme]),
        h("span", {}, `Saved ${saved}`),
        h("span", {}, item.gone ? "Page gone" : STATE_NAMES[item.state]),
      ),
      h("h2", { class: "serif" }, nameOf(item)),
      match === undefined || match === "" ? null : h("p", { class: "quiet" }, match),
      h("p", {}, item.pageDescription || about(item.url)),
      actions,
      link,
      tags(item),
      form(item),
    );
    return [box, text];
  };

  const side = (index: number): HTMLElement | null => {
    const item = items.get(ids[index] ?? "");
    return item === undefined ? null : picture(item);
  };

  const render = (): void => {
    const item = current();
    if (item === undefined) return;
    view.body.replaceChildren(...content(item));
    view.peek(side(at - 1), side(at + 1));
    offer([item.id]);
  };

  const step = (by: -1 | 1): void => {
    if (items.get(ids[at + by] ?? "") === undefined) return;
    void save();
    at += by;
    render();
    view.body.scrollTop = 0;
  };

  const act = async (verdict: Verdict): Promise<void> => {
    const item = current();
    if (item === undefined) return;
    await save();
    if (look.decide !== undefined) {
      app.close();
      look.decide(verdict);
      return;
    }
    try {
      await decide(item.id, verdict);
    } catch (error) {
      record("error", `decision not saved: ${String(error)}`, item.id);
      app.say(`Not saved. ${String(error)}`);
      return;
    }
    app.say(DONE[verdict], () => void revert());
    if (at + 1 < ids.length) step(1);
    else app.close();
  };

  const revert = async (): Promise<void> => {
    try {
      await save();
      const id = await undo();
      if (id === null) return app.say("Nothing to undo.");
      const index = ids.indexOf(id);
      if (index >= 0) at = index;
      render();
      app.say("Undone.");
    } catch (error) {
      record("error", `undo failed: ${String(error)}`);
      app.say(`Not undone. ${String(error)}`);
    }
  };

  view.foot.append(
    verdicts(
      (verdict) => void act(verdict),
      () => void revert(),
    ),
  );
  render();

  const keys: Record<string, () => void> = {
    ArrowLeft: () => void act("discard"),
    ArrowRight: () => void act("keep"),
    ArrowUp: () => void act("hand"),
    ArrowDown: () => void act("later"),
    j: () => step(1),
    k: () => step(-1),
    u: () => void revert(),
    o: () => {
      const item = current();
      if (item !== undefined) openInBrowser(item);
    },
    e: () => view.body.querySelector("input")?.focus(),
  };
  return {
    element: view.element,
    key: (event) => {
      const tag = /^[1-9]$/.test(event.key) ? commonTags()[Number(event.key) - 1] : undefined;
      const run = tag === undefined ? keys[event.key] : (): void => void toggle(tag);
      if (run === undefined) return false;
      if (!event.repeat || event.key === "j" || event.key === "k") run();
      return true;
    },
    closed: () => void save(),
  };
};
