/**
 * The review flow: what to decide today and what each verdict changes. It knows nothing about pages
 * or HTTP, so the web page, a chat bot or anything else gets the same day.
 */
import * as v from "valibot";
import { isLookup, ItemId } from "./item.ts";
import type { Edit, Item } from "./item.ts";

export const DECK_SIZE = 8;
/** How long "not now" keeps an item out of the way. */
export const LATER_MS = 3 * 24 * 60 * 60 * 1000;
export const HANDOFF_TAG = "handoff";

export const Verdict = v.picklist(["keep", "discard", "later", "hand"]);
export type Verdict = v.InferOutput<typeof Verdict>;
export const Decision = v.object({ id: ItemId, verdict: Verdict });

export const THEMES = ["code", "video", "social", "jobs", "things", "reading"] as const;
export type Theme = (typeof THEMES)[number];

/** By site alone. Anything unknown is something to read. */
const SITES: readonly (readonly [Theme, RegExp])[] = [
  [
    "code",
    /(^|\.)(github\.com|github\.io|gitlab\.com|codeberg\.org|npmjs\.com|crates\.io|pypi\.org|huggingface\.co|stackoverflow\.com)$/,
  ],
  ["video", /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|twitch\.tv)$/],
  [
    "social",
    /(^|\.)(x\.com|twitter\.com|instagram\.com|reddit\.com|linkedin\.com|bsky\.app|threads\.net|news\.ycombinator\.com)$/,
  ],
  [
    "things",
    /(^|\.)(amazon\.[a-z.]+|ebay\.[a-z.]+|etsy\.com|aliexpress\.com|ikea\.com|wallapop\.com)$/,
  ],
];

export const themeOf = (link: string): Theme => {
  if (!URL.canParse(link)) return "reading";
  const url = new URL(link);
  const host = url.hostname.replace(/^(www|m)\./, "");
  if (/(^|\.)(jobs|careers)\./.test(host) || /\/(jobs|careers)(\/|$)/i.test(url.pathname))
    return "jobs";
  return SITES.find(([, sites]) => sites.test(host))?.[0] ?? "reading";
};

/** Kept and searchable, but never dealt: pages passed through, and pages that are gone. */
export const isSetAside = (item: Item): boolean => item.gone || isLookup(item.url);

export type Day = {
  /** The most to ask of the owner in one day. */
  readonly quota: number;
  /** Decided since the day began. */
  readonly done: number;
  /** The next few to decide, newest first. */
  readonly items: readonly Item[];
  /** Everything still to decide, today or later. */
  readonly backlog: number;
  readonly setAside: number;
  readonly themes: readonly { readonly theme: Theme; readonly count: number }[];
};

export type Ask = {
  readonly now: number;
  /** When the owner's day began, by their clock. */
  readonly since: number;
  readonly quota: number;
  readonly theme: Theme | null;
  /** Deal on after the quota, because the owner asked to. */
  readonly more: boolean;
};

export const planDay = (all: readonly Item[], ask: Ask): Day => {
  const open = all.filter((item) => item.state === "inbox" && item.laterUntil <= ask.now);
  const due = open.filter((item) => !isSetAside(item)).toSorted((a, b) => (a.id < b.id ? 1 : -1));
  const done = all.filter((item) => item.decidedAt >= ask.since && item.decidedAt > 0).length;
  const room = ask.more ? DECK_SIZE : Math.min(DECK_SIZE, Math.max(0, ask.quota - done));
  const counts = new Map<Theme, number>();
  for (const item of due) {
    const theme = themeOf(item.url);
    counts.set(theme, (counts.get(theme) ?? 0) + 1);
  }
  return {
    quota: ask.quota,
    done,
    items: due
      .filter((item) => ask.theme === null || themeOf(item.url) === ask.theme)
      .slice(0, room),
    backlog: due.length,
    setAside: open.length - due.length,
    themes: THEMES.map((theme) => ({ theme, count: counts.get(theme) ?? 0 }))
      .filter(({ count }) => count > 0)
      .toSorted((a, b) => b.count - a.count),
  };
};

const tagged = (tags: string, tag: string): string => {
  const own = tags
    .split(",")
    .map((each) => each.trim())
    .filter((each) => each !== "");
  return (own.includes(tag) ? own : [...own, tag]).join(", ");
};

/** What a verdict changes, and the edit that takes it back. */
export const editFor = (item: Item, verdict: Verdict, now: number): { edit: Edit; back: Edit } => {
  const { id } = item;
  const back: Edit = { id, state: item.state, tags: item.tags, laterUntil: item.laterUntil };
  switch (verdict) {
    case "keep":
      return { edit: { id, state: "kept", laterUntil: 0 }, back };
    case "discard":
      return { edit: { id, state: "discarded", laterUntil: 0 }, back };
    case "later":
      return { edit: { id, state: "inbox", laterUntil: now + LATER_MS }, back };
    case "hand":
      return {
        edit: { id, state: "kept", tags: tagged(item.tags, HANDOFF_TAG), laterUntil: 0 },
        back,
      };
  }
};
