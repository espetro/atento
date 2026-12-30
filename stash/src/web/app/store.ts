/** The page's copy of the library, and every change made to it. */
import type { Edit } from "../../domain/item.ts";
import type { HANDOFF_TAG, Verdict } from "../../domain/review.ts";
import { call, record } from "./api.ts";
import type { Entry } from "./api.ts";

export const HANDOFF: typeof HANDOFF_TAG = "handoff";
export const items = new Map<string, Entry>();
let since = 0;

/** True when something changed. */
export const sync = async (): Promise<boolean> => {
  let changed = false;
  for (let more = true; more;) {
    // oxlint-disable-next-line no-await-in-loop -- each page says where the next one starts
    const text = await call(`/v1/changes?since=${since}`);
    const page: { items: Entry[]; next: number; more: boolean } = JSON.parse(text);
    for (const item of page.items) items.set(item.id, item);
    changed ||= page.items.length > 0;
    ({ next: since, more } = page);
  }
  return changed;
};

export const hostOf = (link: string): string => new URL(link).hostname.replace(/^(www|m)\./, "");
/** The readable part of an address: a search shows its words, a video its id, anything else its path. */
export const about = (link: string): string => {
  const url = new URL(link);
  const words = url.searchParams.get("q") ?? url.searchParams.get("search_query");
  if (words !== null) return words;
  const video = url.searchParams.get("v");
  if (video !== null) return `video ${video}`;
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Some addresses are not valid UTF-8. Show them as they are.
  }
  return path === "/" ? url.hostname : path.slice(1);
};
export const nameOf = (item: Entry): string => item.title || item.pageTitle || about(item.url);
export const faceOf = (item: Entry) => ({
  title: nameOf(item),
  host: hostOf(item.url),
  theme: item.theme,
});

export const tagsOf = (tags: string): string[] =>
  tags
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag !== "");
/** Offered while fewer tags than these are in use, so that the first press is possible. */
const STARTERS = ["read", "try", "inspiration"];
/** The tags offered as chips: the most used first. Keys 1 to 9 follow this order. */
export const commonTags = (): string[] => {
  const counts = new Map<string, number>();
  for (const item of items.values()) {
    for (const tag of tagsOf(item.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  const used = Array.from(counts)
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
  return [...new Set([...used, ...STARTERS])].slice(0, 9);
};

/** What to send to take a change back. Kept across reloads; the audit log has the full story. */
type Step = { readonly id: string; readonly back: Partial<Edit> };
const steps: Step[] = JSON.parse(localStorage.getItem("stash-undo") ?? "[]");
const keepSteps = (): void => {
  localStorage.setItem("stash-undo", JSON.stringify(steps.slice(-100)));
};

/** Changes go one at a time, so that an undo can never overtake what it takes back. */
let last: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const next = last.then(work, work);
  last = next;
  return next;
};

const put = (text: string): Entry => {
  const item: Entry = JSON.parse(text);
  items.set(item.id, item);
  return item;
};

export type Fields = { state?: Entry["state"]; title?: string; tags?: string; note?: string };

/** An edit the owner typed or pressed. `back` is what undo sends, when there is an undo for it. */
export const change = (id: string, edit: Fields & { laterUntil?: number }, back?: Partial<Edit>) =>
  inTurn(async () => {
    const item = put(await call("/v1/edit", { id, ...edit }));
    if (back !== undefined) {
      steps.push({ id, back });
      keepSteps();
    }
    return item;
  });

export const decide = (id: string, verdict: Verdict) =>
  inTurn(async () => {
    record("action", verdict, id);
    const reply: { item: Entry; back: Edit } = JSON.parse(
      await call("/v1/decide", { id, verdict }),
    );
    items.set(reply.item.id, reply.item);
    steps.push({ id, back: reply.back });
    keepSteps();
    return reply.item;
  });

/** Takes the last change back and says on which item. Null when there is nothing to take back. */
export const undo = () =>
  inTurn(async () => {
    const step = steps.pop();
    if (step === undefined) return null;
    record("action", `undo, back to ${JSON.stringify(step.back)}`, step.id);
    try {
      put(await call("/v1/edit", { ...step.back, id: step.id }));
    } catch (error) {
      steps.push(step);
      throw error;
    }
    keepSteps();
    return step.id;
  });

const offered = new Set<string>();
/** Only what has been on screen counts as offered. */
export const offer = (ids: readonly string[]): void => {
  const fresh = ids.filter((id) => !offered.has(id));
  if (fresh.length === 0) return;
  for (const id of fresh) offered.add(id);
  call("/v1/shown", { ids: fresh }).catch(() => {
    for (const id of fresh) offered.delete(id);
  });
};
