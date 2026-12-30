import { h } from "./dom.ts";

export const field = (name: string, control: HTMLInputElement | HTMLTextAreaElement): HTMLElement =>
  h("label", { class: "field" }, h("span", {}, name), control);

export const searchBox = (value: string, typed: (words: string) => void): HTMLInputElement => {
  const box = h("input", {
    class: "search-box",
    label: "Search saved links",
    attrs: {
      type: "search",
      placeholder: "Search words inside any saved page",
      autocomplete: "off",
    },
  });
  box.value = value;
  box.addEventListener("input", () => typed(box.value));
  return box;
};
