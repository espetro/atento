/**
 * Every component on one page, with made-up links. `pnpm design` writes it to
 * tmp/design-system.html. A new component is added here in the same change that adds it.
 */
import type { Theme } from "../domain/review.ts";
import { button, chip } from "./ui/button.ts";
import { cover } from "./ui/cover.ts";
import { deck, playCard } from "./ui/deck.ts";
import { h } from "./ui/dom.ts";
import { field, searchBox } from "./ui/field.ts";
import { navbar } from "./ui/navbar.ts";
import { finale, segments } from "./ui/stage.ts";
import { themeTile, tile } from "./ui/tile.ts";
import { verdicts } from "./ui/verdicts.ts";

const SAMPLES: readonly (readonly [Theme, string, string])[] = [
  ["code", "github.com", "example/tiny-queue: a durable queue in one file"],
  ["reading", "example.org", "Notes on keeping a library small enough to read"],
  ["video", "youtube.com", "Building a split-flap display from scrap"],
  ["social", "x.com", "A thread on why undo matters more than confirm"],
  ["jobs", "example.com", "Design engineer, remote in Europe"],
  ["things", "shop.example", "A desk lamp that bends the right way"],
];

const art = (at: number): HTMLElement => {
  const [theme, host, title] = SAMPLES[at % SAMPLES.length] ?? ["reading", "example.org", "Sample"];
  return cover({ theme, host, title });
};
const nothing = (): void => {};

const section = (title: string, ...children: readonly Node[]): HTMLElement =>
  h("section", { class: "gallery-part" }, h("h2", { class: "serif" }, title), ...children);

const card = (at: number): HTMLElement => {
  const [theme, host, title] = SAMPLES[at] ?? ["reading", "example.org", "Sample"];
  return playCard({ media: art(at), host, kind: theme, title, text: "What the page says it is." });
};
const pile = deck([card(0), card(1), card(2)], { swiped: nothing, open: nothing });

document.body.append(
  h(
    "main",
    { class: "screen" },
    h("h1", { class: "serif" }, "Stash components"),
    section(
      "Buttons and chips",
      h(
        "div",
        { class: "chips" },
        button("Primary", nothing, "primary"),
        button("Soft", nothing),
        button("Plain", nothing, "plain"),
        chip("Off", false, nothing),
        chip("On", true, nothing),
      ),
    ),
    section(
      "Fields",
      searchBox("", nothing),
      field("Title", h("input")),
      field("Note", h("textarea")),
    ),
    section(
      "Covers, for links without a screenshot",
      h(
        "div",
        { class: "gallery-row" },
        ...SAMPLES.map((_, n) => h("div", { class: "gallery-cover" }, art(n))),
      ),
    ),
    section(
      "Tiles",
      h(
        "div",
        { class: "grid" },
        ...[0, 1].map((n) =>
          h(
            "div",
            {},
            tile({
              media: art(n),
              title: SAMPLES[n]?.[2] ?? "",
              host: SAMPLES[n]?.[1] ?? "",
              tall: n === 1,
              open: nothing,
            }),
          ),
        ),
      ),
      h(
        "div",
        { class: "themes" },
        themeTile({ media: art(0), name: "Code", count: 8 }, nothing),
        themeTile({ media: art(2), name: "Video", count: 1 }, nothing),
      ),
    ),
    section("Verdicts", h("div", { class: "gallery-stage" }, verdicts(nothing, nothing))),
    section(
      "Deck",
      h(
        "div",
        { class: "gallery-stage gallery-deck" },
        segments(3, ["keep", "discard"]),
        pile.element,
      ),
    ),
    section(
      "End of a deck",
      h(
        "div",
        { class: "gallery-stage" },
        finale("Deck cleared.", "8 links decided today.", ["keep", "keep", "discard", "later"]),
      ),
    ),
    section("Navigation", navbar("today", nothing)),
  ),
);
