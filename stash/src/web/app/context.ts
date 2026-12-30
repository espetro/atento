/** What a screen may ask of the page around it. */
import type { Theme, Verdict } from "../../domain/review.ts";

/** Something over the screen: a deck, or one link in full. */
export type Layer = {
  readonly element: HTMLElement;
  /** True when the key meant something here. */
  readonly key: (event: KeyboardEvent) => boolean;
  readonly closed?: () => void;
};

export type Filter = "all" | "review" | "kept" | "handoff" | "aside" | "trash";

export type Look = {
  /** The list being looked through, and where to start in it. */
  readonly ids: readonly string[];
  readonly at: number;
  /** Words around a search match, by id. */
  readonly found?: ReadonlyMap<string, string>;
  /** Set by a deck, which throws its own card. Without it the view decides and moves on. */
  readonly decide?: (verdict: Verdict) => void;
};

export type App = {
  readonly say: (text: string, undo?: () => void) => void;
  readonly open: (layer: Layer) => void;
  /** Closes the top layer. */
  readonly close: () => void;
  readonly review: (theme: Theme | null, more: boolean) => void;
  readonly detail: (look: Look) => void;
  readonly library: (filter: Filter) => void;
};
