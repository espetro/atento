import { h } from "./dom.ts";

export type Tile = {
  readonly media: HTMLElement;
  readonly title: string;
  readonly host: string;
  /** The words found, or what became of it. */
  readonly more?: string;
  readonly tall: boolean;
  readonly open: () => void;
};

export const tile = ({ media, title, host, more, tall, open }: Tile): HTMLButtonElement =>
  h(
    "button",
    { class: "tile", act: open },
    h("span", { class: tall ? "tile-media tall" : "tile-media" }, media),
    h("span", { class: "tile-title" }, title),
    h("span", { class: "tile-host quiet" }, host),
    more === undefined || more === "" ? null : h("span", { class: "tile-more" }, more),
  );

export type Theme = { readonly media: HTMLElement; readonly name: string; readonly count: number };

export const themeTile = ({ media, name, count }: Theme, open: () => void): HTMLButtonElement =>
  h(
    "button",
    { class: "theme", act: open },
    h("span", { class: "theme-media" }, media),
    h(
      "span",
      {},
      h("span", { class: "theme-name" }, name),
      h("span", { class: "quiet theme-count" }, count === 1 ? "1 link" : `${count} links`),
    ),
  );
