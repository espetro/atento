/** Everything the page says to the hub. What it could not report yet waits here. */
import type { Item } from "../../domain/item.ts";
import type { Theme } from "../../domain/review.ts";

export type Entry = Item & {
  readonly lookup: boolean;
  readonly embed: string | null;
  readonly theme: Theme;
};

let signedOut = (): void => {};
export const onSignedOut = (act: () => void): void => {
  signedOut = act;
};
export const signedIn = (): boolean => localStorage.getItem("stash-token") !== null;
export const signIn = (token: string): void => localStorage.setItem("stash-token", token.trim());

export const call = async (path: string, body?: object): Promise<string> => {
  const headers = { authorization: `Bearer ${localStorage.getItem("stash-token") ?? ""}` };
  const reply = await fetch(
    path,
    body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) },
  );
  if (reply.status === 401) {
    localStorage.removeItem("stash-token");
    signedOut();
    throw new Error("That token was refused.");
  }
  if (!reply.ok) throw new Error(`The hub answered ${reply.status}.`);
  return reply.text();
};

const unsent: { at: number; kind: string; itemId: string | undefined; detail: string }[] = [];
const session = Date.now().toString(36);
let sending = false;

export const flush = async (): Promise<void> => {
  const token = localStorage.getItem("stash-token");
  if (sending || unsent.length === 0 || token === null) return;
  sending = true;
  const events = unsent.slice(0, 100);
  try {
    const reply = await fetch("/v1/log", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ session, events }),
    });
    // A refused batch would be refused again, so it goes too.
    if (reply.status < 500) unsent.splice(0, events.length);
  } catch {
    // The next poll tries again.
  }
  sending = false;
};

/** Tells the hub what was pressed or what broke, so that a fault can be followed afterwards. */
export const record = (kind: "action" | "error", detail: string, itemId?: string): void => {
  unsent.push({ at: Date.now(), kind, itemId, detail: detail.slice(0, 1900) });
  if (unsent.length > 500) unsent.shift();
  void flush();
};
