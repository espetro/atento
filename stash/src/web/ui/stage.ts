/** The playful screen around a deck: progress on top, and the end of a deck. */
import type { Verdict } from "../../domain/review.ts";
import { h } from "./dom.ts";

export const segments = (count: number, verdicts: readonly Verdict[]): HTMLElement =>
  h(
    "div",
    { class: "segments", attrs: { "aria-hidden": "true" } },
    ...Array.from({ length: count }, (_, n) => h("i", { class: verdicts[n] ?? "" })),
  );

const LABELS: readonly (readonly [Verdict, string])[] = [
  ["keep", "kept"],
  ["discard", "dropped"],
  ["hand", "handed off"],
  ["later", "later"],
];

export const finale = (
  title: string,
  words: string,
  verdicts: readonly Verdict[],
  ...actions: readonly HTMLElement[]
): HTMLElement =>
  h(
    "div",
    { class: "finale" },
    h("h2", {}, title),
    h("p", {}, words),
    verdicts.length === 0
      ? null
      : h(
          "div",
          { class: "stats" },
          ...LABELS.map(([verdict, label]) =>
            h(
              "div",
              { class: `stat-${verdict}` },
              h("b", {}, String(verdicts.filter((v) => v === verdict).length)),
              label,
            ),
          ),
        ),
    ...actions,
  );

/** Falls inside the screen that earned it, so it leaves with that screen. */
export const confetti = (host: HTMLElement): void => {
  const colours = ["--keep", "--drop", "--hand", "--later"];
  for (let n = 0; n < 70; n++) {
    const piece = h("span", { class: "confetti", attrs: { "aria-hidden": "true" } });
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = `var(${colours[n % colours.length] ?? "--keep"})`;
    piece.style.animationDelay = `${Math.random() * 0.7}s`;
    piece.addEventListener("animationend", () => piece.remove());
    host.append(piece);
  }
};
