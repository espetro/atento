/** A stack of cards thrown left, right, up or down. A tap that does not drag opens the card. */
import type { Verdict } from "../../domain/review.ts";
import { h } from "./dom.ts";

export type CardFace = {
  readonly media: HTMLElement;
  readonly host: string;
  readonly kind: string;
  readonly title: string;
  readonly text: string;
};

const STAMPS: Record<Verdict, string> = {
  keep: "KEEP",
  discard: "NOPE",
  hand: "HAND OFF",
  later: "NOT NOW",
};
const AWAY: Record<Verdict, string> = {
  keep: "translate(140%, -6%) rotate(18deg)",
  discard: "translate(-140%, -6%) rotate(-18deg)",
  hand: "translate(0, -130%)",
  later: "translate(0, 130%)",
};
const FAR = 100;
const TAP = 8;

export const playCard = ({ media, host, kind, title, text }: CardFace): HTMLElement =>
  h(
    "article",
    { class: "play", attrs: { tabindex: "0" } },
    h("div", { class: "play-media" }, media),
    h(
      "div",
      { class: "play-text" },
      h("p", { class: "play-meta" }, h("span", {}, host), h("span", {}, kind)),
      h("h2", {}, title),
      text === "" ? null : h("p", { class: "play-about" }, text),
    ),
    ...Object.entries(STAMPS).map(([verdict, word]) =>
      h("span", { class: `stamp stamp-${verdict}`, attrs: { "aria-hidden": "true" } }, word),
    ),
  );

export type Deck = {
  readonly element: HTMLElement;
  /** Which card is on top; the number of cards when all are gone. */
  readonly at: () => number;
  /** Throws the top card away. False when there is none. */
  readonly throw: (verdict: Verdict) => boolean;
  /** Brings the last thrown card back. */
  readonly back: () => void;
};

export type DeckActions = {
  readonly swiped: (verdict: Verdict) => void;
  readonly open: (index: number) => void;
};

const toward = (dx: number, dy: number): Verdict => {
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "keep" : "discard";
  return dy < 0 ? "hand" : "later";
};

const stamp = (card: HTMLElement, verdict: Verdict | null, strength: number): void => {
  for (const mark of card.querySelectorAll<HTMLElement>(".stamp")) {
    const shown = verdict !== null && mark.classList.contains(`stamp-${verdict}`);
    mark.style.opacity = shown ? String(strength) : "0";
  }
};

export const deck = (cards: readonly HTMLElement[], actions: DeckActions): Deck => {
  const element = h("div", { class: "deck" }, ...cards);
  let top = 0;
  const lay = (): void => {
    cards.forEach((card, index) => {
      const depth = index - top;
      card.inert = depth !== 0;
      if (depth < 0) {
        card.style.opacity = "0";
        return;
      }
      card.style.zIndex = String(50 - depth);
      card.style.opacity = depth > 2 ? "0" : "1";
      card.style.transform = `translateY(${Math.min(depth, 2) * 14}px) scale(${1 - Math.min(depth, 2) * 0.05})`;
      stamp(card, null, 0);
    });
  };
  const send = (verdict: Verdict): boolean => {
    const card = cards[top];
    if (card === undefined) return false;
    stamp(card, verdict, 1);
    top += 1;
    lay();
    card.style.transform = AWAY[verdict];
    return true;
  };

  cards.forEach((card, index) => {
    let start: { x: number; y: number } | null = null;
    let dx = 0;
    let dy = 0;
    card.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      start = { x: event.clientX, y: event.clientY };
      dx = 0;
      dy = 0;
      card.setPointerCapture(event.pointerId);
      card.style.transition = "none";
    });
    card.addEventListener("pointermove", (event) => {
      if (start === null) return;
      dx = event.clientX - start.x;
      dy = event.clientY - start.y;
      card.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
      const reach = Math.max(Math.abs(dx), Math.abs(dy));
      stamp(card, toward(dx, dy), Math.min(1, reach / FAR));
    });
    const release = (event: PointerEvent): void => {
      if (start === null) return;
      start = null;
      card.style.transition = "";
      const reach = Math.max(Math.abs(dx), Math.abs(dy));
      const lifted = event.type === "pointerup";
      if (lifted && reach > FAR) {
        const verdict = toward(dx, dy);
        if (send(verdict)) actions.swiped(verdict);
        return;
      }
      lay();
      if (lifted && reach < TAP) actions.open(index);
    };
    card.addEventListener("pointerup", release);
    card.addEventListener("pointercancel", release);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        actions.open(index);
      }
    });
  });
  lay();
  return {
    element,
    at: () => top,
    throw: send,
    back: () => {
      if (top === 0) return;
      top -= 1;
      lay();
    },
  };
};
