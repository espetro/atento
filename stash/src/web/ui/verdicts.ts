import type { Verdict } from "../../domain/review.ts";
import { h } from "./dom.ts";
import { icon } from "./icon.ts";
import type { Icon } from "./icon.ts";

const round = (name: Icon, label: string, act: () => void): HTMLButtonElement =>
  h(
    "button",
    { class: `verdict verdict-${name}`, label, act },
    icon(name, name === "keep" || name === "discard" ? 32 : 24),
  );

/** The same row wherever something is decided: under the deck and in the detail view. */
export const verdicts = (decide: (verdict: Verdict) => void, undo: () => void): HTMLElement =>
  h(
    "div",
    { class: "verdicts", label: "Decide", attrs: { role: "group" } },
    round("undo", "Undo", undo),
    round("discard", "Discard", () => decide("discard")),
    round("later", "Not now", () => decide("later")),
    round("hand", "Hand off", () => decide("hand")),
    round("keep", "Keep", () => decide("keep")),
  );
