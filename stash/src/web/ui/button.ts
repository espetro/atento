import { h } from "./dom.ts";

type Kind = "primary" | "soft" | "plain";
export const button = (text: string, act: () => void, kind: Kind = "soft"): HTMLButtonElement =>
  h("button", { class: `btn btn-${kind}`, act }, text);

/** A toggle: tags and filters. */
export const chip = (text: string, pressed: boolean, act: () => void): HTMLButtonElement =>
  h("button", { class: "chip", act, attrs: { "aria-pressed": String(pressed) } }, text);
