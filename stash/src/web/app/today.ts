/** The first screen: what is asked of today, and the ways into it. */
import type { Day, Theme } from "../../domain/review.ts";
import { button } from "../ui/button.ts";
import { cover } from "../ui/cover.ts";
import { h } from "../ui/dom.ts";
import { themeTile } from "../ui/tile.ts";
import { call } from "./api.ts";
import type { Entry } from "./api.ts";
import type { App } from "./context.ts";
import { picture } from "./media.ts";
import { items } from "./store.ts";
import { count, spelled, THEME_NAMES } from "./words.ts";

export type Plan = Omit<Day, "items"> & { readonly items: readonly Entry[] };

export const dayStart = (): number => new Date().setHours(0, 0, 0, 0);

export const plan = async (theme: Theme | null, more: boolean): Promise<Plan> => {
  const query = `since=${dayStart()}&theme=${theme ?? ""}${more ? "&more=1" : ""}`;
  const day: Plan = JSON.parse(await call(`/v1/deck?${query}`));
  for (const item of day.items) items.set(item.id, item);
  return day;
};

const headline = (day: Plan, size: number): HTMLElement => {
  const left = Math.min(day.backlog, Math.max(0, day.quota - day.done));
  const decks = Math.ceil(left / size);
  const [first, second] =
    day.backlog === 0
      ? ["All clear.", "Nothing to decide."]
      : left === 0
        ? ["Done for today.", `${count(day.done, "link")} decided.`]
        : [
            day.done === 0 ? `${spelled(left)} for today.` : `${spelled(left)} left today.`,
            decks === 1 ? "In one short deck." : `In ${spelled(decks).toLowerCase()} short decks.`,
          ];
  return h("h1", { class: "serif today-head rise" }, first, h("span", { class: "quiet" }, second));
};

export const today = (app: App, day: Plan, deckSize: number): HTMLElement => {
  const left = Math.min(day.backlog, Math.max(0, day.quota - day.done));
  const date = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const aside = h(
    "p",
    { class: "note quiet" },
    `${count(day.setAside, "search page or dead link", "search pages and dead links")} set aside. `,
    button("Show", () => app.library("aside"), "plain"),
  );
  return h(
    "main",
    { class: "screen today" },
    h(
      "div",
      { class: "screen-head" },
      h("span", { class: "serif brand" }, "Stash"),
      h("span", { class: "quiet" }, date),
    ),
    headline(day, deckSize),
    day.done === 0 || left === 0
      ? null
      : h("p", { class: "quiet" }, `${day.done} of today's ${day.quota} decided.`),
    day.items.length === 0
      ? null
      : h("div", { class: "fan rise" }, ...day.items.slice(0, 3).map((item) => picture(item))),
    day.backlog === 0
      ? null
      : h(
          "div",
          { class: "today-go rise" },
          left > 0
            ? button(
                day.done === 0 ? "Start the first deck" : "Start the next deck",
                () => app.review(null, false),
                "primary",
              )
            : button("Keep going", () => app.review(null, true), "primary"),
        ),
    day.themes.length === 0 ? null : h("p", { class: "quiet themes-head" }, "Or pick a theme"),
    h(
      "div",
      { class: "themes" },
      ...day.themes.map(({ theme, count: links }) =>
        themeTile(
          {
            media: cover({ title: "", host: "", theme }),
            name: THEME_NAMES[theme],
            count: links,
          },
          () => app.review(theme, left === 0),
        ),
      ),
    ),
    day.setAside === 0 ? null : aside,
  );
};
