/** A run through decks. The hub deals them; a verdict is saved as the card leaves. */
import type { Theme, Verdict } from "../../domain/review.ts";
import { button } from "../ui/button.ts";
import { deck, playCard } from "../ui/deck.ts";
import type { Deck } from "../ui/deck.ts";
import { h } from "../ui/dom.ts";
import { icon } from "../ui/icon.ts";
import { confetti, finale, segments } from "../ui/stage.ts";
import { verdicts } from "../ui/verdicts.ts";
import { record } from "./api.ts";
import type { Entry } from "./api.ts";
import type { App, Layer } from "./context.ts";
import { picture } from "./media.ts";
import { about, decide, hostOf, nameOf, offer, undo } from "./store.ts";
import { plan } from "./today.ts";
import type { Plan } from "./today.ts";
import { count, THEME_NAMES } from "./words.ts";

const card = (item: Entry): HTMLElement =>
  playCard({
    media: picture(item),
    host: hostOf(item.url),
    kind: THEME_NAMES[item.theme],
    title: nameOf(item),
    text: item.pageDescription || about(item.url),
  });

export const review = (app: App, theme: Theme | null, more: boolean, deckSize: number): Layer => {
  const counter = h("p", { class: "stage-count" });
  const bar = h("div");
  const body = h("div", { class: "stage-body" });
  const column = h(
    "div",
    { class: "stage-column" },
    h(
      "div",
      { class: "stage-head" },
      h("h1", {}, theme === null ? "Inbox zero run" : THEME_NAMES[theme]),
      h("button", { class: "stage-close", label: "Close", act: app.close }, icon("close", 20)),
    ),
    counter,
    bar,
    body,
  );
  const element = h(
    "div",
    { class: "stage", label: "Deck", attrs: { role: "dialog", "aria-modal": "true" } },
    column,
  );

  let cards: readonly Entry[] = [];
  let pile: Deck | null = null;
  let thrown: Verdict[] = [];
  let day: Plan | null = null;
  let extra = more;
  let live = true;

  const show = (): void => {
    if (day === null) return;
    const decided = day.done + thrown.length;
    const total = Math.max(1, Math.ceil(Math.max(day.quota, decided) / deckSize));
    const at = Math.min(total, Math.floor(day.done / deckSize) + 1);
    counter.replaceChildren(
      h(
        "span",
        {},
        `Deck ${at} of ${total} · ${Math.min(thrown.length + 1, cards.length)} of ${cards.length}`,
      ),
      h("span", {}, `${day.backlog - thrown.length} left in the backlog`),
    );
    bar.replaceChildren(segments(cards.length, thrown));
  };

  const end = (): void => {
    if (day === null || !live) return;
    const done = day.done + thrown.length;
    const quota = day.quota;
    const left = day.backlog - thrown.length;
    const empty = theme !== null && thrown.length === 0;
    const words =
      left === 0
        ? "The inbox is empty."
        : done >= quota
          ? `That is today's ${quota}. The rest can wait.`
          : `${count(done, "link")} decided today.`;
    const next = button(done >= quota ? "Keep going" : "Next deck", () => {
      extra ||= done >= quota;
      void deal();
    });
    body.replaceChildren(
      finale(
        empty ? "Nothing here." : "Deck cleared.",
        words,
        thrown,
        ...(left === 0 || empty ? [] : [next]),
        button("Back to today", app.close, "plain"),
      ),
    );
    counter.replaceChildren();
    if (thrown.length > 0) confetti(element);
  };

  const commit = async (item: Entry, verdict: Verdict): Promise<void> => {
    thrown.push(verdict);
    show();
    const last = pile !== null && pile.at() === cards.length;
    // Let the last card leave before the screen changes.
    if (last) {
      setTimeout(() => {
        if (pile?.at() === cards.length) end();
      }, 450);
    }
    try {
      await decide(item.id, verdict);
    } catch (error) {
      record("error", `decision not saved: ${String(error)}`, item.id);
      app.say(`Not saved. ${String(error)}`);
      void deal();
    }
  };

  const act = (verdict: Verdict): void => {
    const item = cards[pile?.at() ?? cards.length];
    if (item !== undefined && pile?.throw(verdict) === true) void commit(item, verdict);
  };

  const revert = async (): Promise<void> => {
    try {
      const id = await undo();
      if (id === null) return app.say("Nothing to undo.");
      app.say("Undone.");
      // The card just thrown comes back; anything older is dealt again.
      if (pile !== null && cards[pile.at() - 1]?.id === id) {
        thrown.pop();
        if (!body.contains(pile.element)) body.replaceChildren(pile.element, controls);
        pile.back();
        show();
      } else {
        await deal();
      }
    } catch (error) {
      record("error", `undo failed: ${String(error)}`);
      app.say(`Not undone. ${String(error)}`);
    }
  };

  const controls = verdicts(act, () => void revert());

  const open = (index: number): void => {
    app.detail({ ids: cards.map((item) => item.id), at: index, decide: act });
  };

  const deal = async (): Promise<void> => {
    try {
      const next = await plan(theme, extra);
      day = next;
      cards = next.items;
      thrown = [];
      if (cards.length === 0) return end();
      pile = deck(cards.map(card), {
        swiped: (verdict) => {
          const item = cards[(pile?.at() ?? 0) - 1];
          if (item !== undefined) void commit(item, verdict);
        },
        open,
      });
      body.replaceChildren(pile.element, controls);
      show();
      offer(cards.map((item) => item.id));
    } catch (error) {
      record("error", `deck not dealt: ${String(error)}`);
      app.say(`The hub did not answer. ${String(error)}`);
    }
  };
  void deal();

  const keys: Record<string, () => void> = {
    ArrowLeft: () => act("discard"),
    ArrowRight: () => act("keep"),
    ArrowUp: () => act("hand"),
    ArrowDown: () => act("later"),
    u: () => void revert(),
    Enter: () => {
      if (pile !== null && pile.at() < cards.length) open(pile.at());
    },
  };
  return {
    element,
    key: (event) => {
      // A held key must not throw away a row of links.
      const run = keys[event.key];
      if (run === undefined) return false;
      // Enter on a button presses the button.
      if (event.key === "Enter" && event.target instanceof HTMLButtonElement) return false;
      if (!event.repeat) run();
      return true;
    },
    closed: () => {
      live = false;
    },
  };
};
