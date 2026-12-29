import type { Item, Revision, Save } from "./item.ts";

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

export interface Library {
  /** Returns only once the save would survive a crash. */
  save(save: Save, receivedAt: number): SaveOutcome;
  changesSince(revision: Revision, limit: number): ChangePage;
}
