import { h } from "./dom.ts";
import { icon } from "./icon.ts";

export type Tab = "today" | "library" | "search";

/** Two places in one pill, and search on its own as a round button. */
export const navbar = (on: Tab | null, go: (tab: Tab) => void): HTMLElement => {
  const item = (tab: Tab, ...children: (Node | string)[]): HTMLButtonElement =>
    h(
      "button",
      {
        class: tab === "search" ? "nav-search" : "nav-tab",
        act: () => go(tab),
        attrs: on === tab ? { "aria-current": "page" } : {},
        ...(tab === "search" ? { label: "Search" } : {}),
      },
      ...children,
    );
  return h(
    "nav",
    { class: "nav", label: "Main" },
    h(
      "div",
      { class: "nav-pill" },
      item("today", icon("today", 22), "Today"),
      item("library", icon("library", 22), "Library"),
    ),
    item("search", icon("search", 24)),
  );
};
