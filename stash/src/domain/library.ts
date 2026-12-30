import type { Edit, Item, ItemId, Revision, Save, Preview } from "./item.ts";

export type SaveOutcome =
  | { readonly kind: "stored"; readonly revision: Revision }
  | { readonly kind: "duplicate"; readonly revision: Revision }
  /** The ID already belongs to another link. Never report this as saved: the sender would drop the link. */
  | { readonly kind: "conflict" };

export type ChangePage = {
  readonly items: readonly Item[];
  /** Ask for changes since this revision next. */
  readonly next: Revision;
  readonly more: boolean;
};

/** An item the full-text index matched, with the words around the match in its page text. */
export type Hit = { readonly id: string; readonly snippet: string };

/** One line of the audit log. `library` events are changes to items; the rest is context. */
export type LogEvent = {
  readonly seq: number;
  readonly at: number;
  readonly source: "library" | "hub" | "page";
  readonly kind: string;
  readonly itemId: string | null;
  /** The item's row before and after, as JSON. */
  readonly before: string | null;
  readonly after: string | null;
  readonly detail: string;
};

export type Note = {
  readonly at: number;
  readonly source: "hub" | "page";
  readonly kind: string;
  readonly itemId: string | null;
  readonly detail: string;
};

/** Screenshots of items. They can be made again, so they are not part of the library. */
export interface Shots {
  write(id: ItemId, shots: readonly string[]): void;
  read(id: ItemId): readonly string[];
}

export interface Library {
  /** Records what unpacking found. False when there is no such item. */
  unpacked(preview: Preview, at: number): boolean;
  note(notes: readonly Note[]): void;
  /** Every word must start a word somewhere in the item or its page. Best match first. */
  search(words: string, limit: number): readonly Hit[];
  events(since: number, limit: number): readonly LogEvent[];
  /** Returns only once the save would survive a crash. */
  save(save: Save, receivedAt: number): SaveOutcome;
  changesSince(revision: Revision, limit: number): ChangePage;
  /** Null when there is no such item. A change that alters nothing does not take a revision. */
  edit(edit: Edit, at: number): Item | null;
  find(id: ItemId): Item | null;
  /** Everything undecided, and everything decided since then. */
  forReview(since: number): readonly Item[];
  /** Records when the owner was first offered these. Not part of the history. */
  shown(ids: readonly ItemId[], at: number): void;
}
