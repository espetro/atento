import type { Edit, Item, ItemId, Revision, Save } from "./item.ts";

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

export interface Library {
  note(notes: readonly Note[]): void;
  events(since: number, limit: number): readonly LogEvent[];
  /** Returns only once the save would survive a crash. */
  save(save: Save, receivedAt: number): SaveOutcome;
  changesSince(revision: Revision, limit: number): ChangePage;
  /** Null when there is no such item. A change that alters nothing does not take a revision. */
  edit(edit: Edit): Item | null;
  /** Records when the owner was first offered these. Not part of the history. */
  shown(ids: readonly ItemId[], at: number): void;
}
