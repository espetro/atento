import { h } from "./dom.ts";

/** Says what just happened where the thumb is. Screen readers hear every message. */
const nothing = (): void => {};

export const toaster = (): {
  readonly element: HTMLElement;
  readonly say: (text: string, undo?: () => void) => void;
} => {
  const words = h("span", { attrs: { role: "status" } });
  let back = nothing;
  const undo = h("button", { class: "toast-undo", act: () => back() }, "Undo");
  const element = h("div", { class: "toast" }, words, undo);
  element.hidden = true;
  let timer = 0;
  return {
    element,
    say: (text, act) => {
      words.textContent = text;
      undo.hidden = act === undefined;
      back = act ?? back;
      element.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        element.hidden = true;
      }, 4000);
    },
  };
};
