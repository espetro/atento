/** Everything saved, to look through. The search screen is the same grid with words to match. */
import { chip } from "../ui/button.ts";
import { h } from "../ui/dom.ts";
import { searchBox } from "../ui/field.ts";
import { tile } from "../ui/tile.ts";
import { call, record } from "./api.ts";
import type { Entry } from "./api.ts";
import type { App, Filter } from "./context.ts";
import { picture } from "./media.ts";
import { about, HANDOFF, hostOf, items, nameOf, tagsOf } from "./store.ts";
import { count } from "./words.ts";

const BATCH = 40;

const aside = (item: Entry): boolean => item.gone || item.lookup;
const FILTERS: readonly (readonly [Filter, string, (item: Entry) => boolean])[] = [
  ["all", "All", (item) => item.state !== "discarded" && !aside(item)],
  ["review", "To review", (item) => item.state === "inbox" && !aside(item)],
  ["kept", "Kept", (item) => item.state === "kept"],
  ["handoff", "Handed off", (item) => tagsOf(item.tags).includes(HANDOFF)],
  ["aside", "Set aside", (item) => item.state !== "discarded" && aside(item)],
  ["trash", "Trash", (item) => item.state === "discarded"],
];

const newest = (list: Entry[]): Entry[] => list.toSorted((a, b) => (a.id < b.id ? 1 : -1));
const columns = (): number =>
  window.innerWidth < 700 ? 2 : window.innerWidth < 1000 ? 3 : window.innerWidth < 1300 ? 4 : 5;

/** A masonry that fills as the end comes near. */
const grid = (app: App, list: readonly Entry[], found: ReadonlyMap<string, string>) => {
  const lanes = Array.from({ length: columns() }, () => h("div"));
  const element = h("div", { class: "grid" }, ...lanes);
  const end = h("div");
  const ids = list.map((item) => item.id);
  let filled = 0;
  const fill = (upTo: number): void => {
    for (; filled < Math.min(upTo, list.length); filled++) {
      const item = list[filled];
      if (item === undefined) continue;
      const at = filled;
      lanes[at % lanes.length]?.append(
        tile({
          media: picture(item),
          title: nameOf(item),
          host: hostOf(item.url),
          more: found.get(item.id) ?? "",
          tall: at % 5 === 1 || at % 5 === 3,
          open: () => app.detail({ ids, at, found }),
        }),
      );
    }
  };
  fill(BATCH);
  new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) fill(filled + BATCH);
    },
    { rootMargin: "800px" },
  ).observe(end);
  return { element: h("div", {}, element, end), fill, filled: () => filled };
};

export type Screen = {
  readonly element: HTMLElement;
  /** Draws again after the library changed, keeping what was scrolled into view. */
  readonly refresh: () => void;
};

export const library = (app: App, first: Filter): Screen => {
  let filter = first;
  let shown: ReturnType<typeof grid> | null = null;
  const chips = h("div", { class: "chips chips-scroll", label: "Show", attrs: { role: "group" } });
  const results = h("div");
  const refresh = (): void => {
    const all = Array.from(items.values());
    chips.replaceChildren(
      ...FILTERS.map(([key, label, keep]) =>
        chip(`${label} ${all.filter(keep).length}`, key === filter, () => {
          filter = key;
          shown = null;
          refresh();
        }),
      ),
    );
    const keep = FILTERS.find(([key]) => key === filter)?.[2] ?? (() => true);
    const list = newest(all.filter(keep));
    const before = shown?.filled() ?? 0;
    shown = grid(app, list, new Map());
    shown.fill(before);
    results.replaceChildren(
      list.length === 0 ? h("p", { class: "note quiet" }, "Nothing here.") : shown.element,
    );
  };
  refresh();
  return {
    element: h(
      "main",
      { class: "screen" },
      h("div", { class: "screen-head" }, h("h1", { class: "serif" }, "Library")),
      chips,
      results,
    ),
    refresh,
  };
};

const matches = (item: Entry, words: readonly string[]): boolean => {
  const text = [
    item.title,
    item.pageTitle,
    item.pageDescription,
    about(item.url),
    item.url,
    item.tags,
    item.note,
  ]
    .join(" ")
    .toLowerCase();
  return words.every((word) => text.includes(word));
};

let typedBefore = "";

export const search = (app: App): Screen => {
  /** What the hub's index found: the words of a page are only there. */
  let hits = new Map<string, string>();
  let asked = 0;
  const results = h("div");
  const total = h("span", { class: "quiet", attrs: { role: "status" } });
  const refresh = (): void => {
    const words = typedBefore.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      total.textContent = "";
      results.replaceChildren(
        h("p", { class: "note quiet" }, "Titles, notes, tags and the words on each page."),
      );
      return;
    }
    const list = newest(
      Array.from(items.values()).filter((item) => matches(item, words) || hits.has(item.id)),
    );
    total.textContent = count(list.length, "match", "matches");
    // Say why something is listed only when nothing visible on it holds the words.
    const why = new Map(
      list
        .filter((item) => !matches(item, words))
        .map((item) => [item.id, hits.get(item.id) ?? ""]),
    );
    results.replaceChildren(grid(app, list, why).element);
  };
  const lookFurther = async (words: string): Promise<void> => {
    const turn = ++asked;
    try {
      const text = await call(`/v1/search?q=${encodeURIComponent(words.slice(0, 200))}`);
      const reply: { hits: { id: string; snippet: string }[] } = JSON.parse(text);
      // A slow answer to an earlier search must not replace a newer one.
      if (turn !== asked) return;
      hits = new Map(reply.hits.map((hit) => [hit.id, hit.snippet]));
      refresh();
    } catch (error) {
      record("error", `page text not searched: ${String(error)}`);
      app.say(`Page text was not searched. ${String(error)}`);
    }
  };
  const box = searchBox(typedBefore, (typed) => {
    typedBefore = typed;
    hits = new Map();
    asked += 1;
    refresh();
    if (typed.trim() !== "") void lookFurther(typed);
  });
  refresh();
  if (typedBefore.trim() !== "") void lookFurther(typedBefore);
  requestAnimationFrame(() => box.focus());
  return {
    element: h(
      "main",
      { class: "screen" },
      h("div", { class: "screen-head" }, h("h1", { class: "serif" }, "Search"), total),
      box,
      results,
    ),
    refresh,
  };
};
