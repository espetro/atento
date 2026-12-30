/** One item on the whole screen, with its neighbours showing blurred at the sides. */
import { h } from "./dom.ts";
import { icon } from "./icon.ts";

export type Sheet = {
  readonly element: HTMLElement;
  readonly body: HTMLElement;
  readonly foot: HTMLElement;
  /** What shows at each side; null when there is no neighbour. */
  readonly peek: (before: HTMLElement | null, after: HTMLElement | null) => void;
};

export type SheetActions = {
  readonly close: () => void;
  readonly step: (by: -1 | 1) => void;
};

export const sheet = ({ close, step }: SheetActions): Sheet => {
  const side = (by: -1 | 1): HTMLButtonElement =>
    h("button", {
      class: by < 0 ? "peek peek-before" : "peek peek-after",
      label: by < 0 ? "Previous link" : "Next link",
      act: () => step(by),
    });
  const before = side(-1);
  const after = side(1);
  const body = h("div", { class: "sheet-body" });
  const foot = h("div", { class: "sheet-foot" });
  const shut = h("button", { class: "sheet-close", label: "Close", act: close }, icon("close"));
  const panel = h("section", { class: "sheet-panel", label: "Link details" }, shut, body, foot);
  const element = h(
    "div",
    { class: "sheet", label: "Link", attrs: { role: "dialog", "aria-modal": "true" } },
    before,
    panel,
    after,
  );
  return {
    element,
    body,
    foot,
    peek: (left, right) => {
      before.replaceChildren(...(left === null ? [] : [left]));
      after.replaceChildren(...(right === null ? [] : [right]));
      before.disabled = left === null;
      after.disabled = right === null;
    },
  };
};
