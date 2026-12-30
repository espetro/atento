/** A link without a screenshot still gets a picture: artwork chosen by what kind of link it is. */
import type { Theme } from "../../domain/review.ts";
import { h } from "./dom.ts";
import { icon } from "./icon.ts";

export type Face = { readonly title: string; readonly host: string; readonly theme: Theme };

/** The same link always gets the same colours. */
const pick = (text: string): number => {
  let sum = 0;
  for (const letter of text) sum = (sum * 31 + letter.charCodeAt(0)) % 997;
  return sum % 3;
};

const lines = (count: number): HTMLElement =>
  h("div", { class: "cover-lines" }, ...Array.from({ length: count }, () => h("i")));

export const cover = ({ title, host, theme }: Face): HTMLElement =>
  h(
    "div",
    { class: `cover cover-${theme} tone-${pick(host + title)}`, attrs: { "aria-hidden": "true" } },
    h("span", { class: "cover-host" }, host),
    h("strong", { class: "cover-title" }, title),
    lines(theme === "code" ? 6 : 3),
    theme === "video" && h("span", { class: "cover-play" }, icon("play", 28)),
    h("span", { class: "cover-shape" }),
  );

/** A screenshot from the hub, as base64 JPEG. */
export const shot = (data: string, alt: string): HTMLImageElement =>
  h("img", { class: "shot", attrs: { alt, src: `data:image/jpeg;base64,${data}` } });
