import * as v from "valibot";

/**
 * Unix time of the save in microseconds, as 16 digits: 13 for the millisecond and 3 random ones.
 * Always the same length, so ordering by text, by number and by time saved all agree.
 */
export const ItemId = v.pipe(v.string(), v.regex(/^[1-9]\d{15}$/), v.brand("ItemId"));
export type ItemId = v.InferOutput<typeof ItemId>;

const isWebUrl = (text: string): boolean => {
  if (text.length > 8192 || !/^https?:\/\//i.test(text)) return false;
  return URL.canParse(text);
};

/** Stored exactly as it was shared. Normalising is a later, separate concern. */
export const WebUrl = v.pipe(v.string(), v.check(isWebUrl, "not a web link"), v.brand("WebUrl"));
export type WebUrl = v.InferOutput<typeof WebUrl>;

/**
 * A page passed through on the way to something else: search results, a sign-in or account page,
 * the owner's own mail or files. It is kept, ranked low and never enriched. Worked out from the
 * address each time, so a better rule applies to what is already stored.
 */
export const isLookup = (link: string): boolean => {
  if (!URL.canParse(link)) return false;
  const url = new URL(link);
  const host = url.hostname.replace(/^www\./, "");
  if (/^(accounts|login|mail|drive|nid)\./.test(host)) return true;
  if (/\/(login|signin|sign-in|nidlogin|authwall|account)([./]|$)/i.test(url.pathname)) return true;
  const searched = ["q", "query", "search_query", "k"].some((name) => url.searchParams.has(name));
  if (!searched) return false;
  if (/(^|\.)(google\.[a-z.]+|duckduckgo\.com|bing\.com)$/.test(host) && url.pathname === "/") {
    return true;
  }
  return /\/(search|results|s)\/?$/.test(url.pathname);
};

/**
 * The address of the site's own embeddable view of a post or video, or null when it has none.
 * Only these hosts are ever framed by the page.
 */
export const embedOf = (link: string): string | null => {
  if (!URL.canParse(link)) return null;
  const url = new URL(link);
  const host = url.hostname.replace(/^(www|m)\./, "");
  const path = url.pathname;
  if (host === "instagram.com") {
    const post = /^\/(?:[^/]+\/)?(p|reel|tv)\/([\w-]+)/.exec(path);
    return post === null ? null : `https://www.instagram.com/${post[1]}/${post[2]}/embed/`;
  }
  if (host === "youtube.com" || host === "youtu.be") {
    const short = /^\/(?:shorts\/)?([\w-]{11})$/.exec(path)?.[1];
    const id = path === "/watch" ? url.searchParams.get("v") : short;
    return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "x.com" || host === "twitter.com") {
    const id = /^\/[^/]+\/status\/(\d+)/.exec(path)?.[1];
    return id ? `https://platform.twitter.com/embed/Tweet.html?id=${id}` : null;
  }
  if (host === "linkedin.com") {
    const post = /(activity|ugcPost|share)[-:](\d{19})/.exec(path);
    return post === null
      ? null
      : `https://www.linkedin.com/embed/feed/update/urn:li:${post[1]}:${post[2]}`;
  }
  return null;
};

/** An ISO 8601 date and time with an offset, which is what iOS Shortcuts writes. */
const isTimestamp = (text: string): boolean =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/.test(text) &&
  !Number.isNaN(Date.parse(text));

export const Timestamp = v.pipe(
  v.string(),
  v.check(isTimestamp, "not an ISO 8601 time"),
  v.brand("Timestamp"),
);
export type Timestamp = v.InferOutput<typeof Timestamp>;

export type Save = {
  readonly id: ItemId;
  readonly url: WebUrl;
  readonly savedAt: Timestamp;
};

/** What a device sends. It picks the suffix once and keeps it, so a retry gets the same ID. */
const SentSave = v.object({
  url: WebUrl,
  savedAt: Timestamp,
  suffix: v.pipe(v.string(), v.regex(/^\d{3}$/)),
});

/** Sent by Shortcuts installed before 2026-12-30: local time in the ID, whole seconds in savedAt. */
const OldSave = v.object({
  id: v.pipe(v.string(), v.regex(/^\d{17}-\d{9}$/)),
  url: v.string(),
  savedAt: Timestamp,
});

/** Migration 2 in src/library/schema.ts does the same to saves that were already stored. */
const upgrade = (input: unknown): unknown => {
  const old = v.safeParse(OldSave, input);
  if (!old.success) return input;
  const { id, url, savedAt } = old.output;
  const day = `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}`;
  const time = `${id.slice(8, 10)}:${id.slice(10, 12)}:${id.slice(12, 14)}.${id.slice(14, 17)}`;
  return { url, savedAt: `${day}T${time}${savedAt.slice(19)}`, suffix: id.slice(-3) };
};

/** Null when the input is not a save. The ID is worked out here, so it cannot disagree with savedAt. */
export const parseSave = (input: unknown): Save | null => {
  const sent = v.safeParse(SentSave, upgrade(input));
  if (!sent.success) return null;
  const { url, savedAt, suffix } = sent.output;
  const id = v.safeParse(ItemId, `${Date.parse(savedAt)}${suffix}`);
  return id.success ? { id: id.output, url, savedAt } : null;
};

/** Position in the library's history. Every change gets the next one. */
export const Revision = v.pipe(
  v.number(),
  v.check((n: number) => Number.isSafeInteger(n) && n >= 0, "not a revision"),
  v.brand("Revision"),
);
export type Revision = v.InferOutput<typeof Revision>;

const text = (limit: number) =>
  v.pipe(
    v.string(),
    v.check((s: string) => s.length <= limit, "too long"),
  );

/** "inbox" is untriaged. "discarded" is kept until a trash rule removes it. */
export const State = v.picklist(["inbox", "kept", "discarded"]);
export type State = v.InferOutput<typeof State>;

/** What the owner can change. A field left out stays as it is. */
export const Edit = v.object({
  id: ItemId,
  state: v.optional(State),
  title: v.optional(text(500)),
  note: v.optional(text(20_000)),
  tags: v.optional(text(500)),
  /** Hub clock, in milliseconds: left out of review until then. 0 brings it back. */
  laterUntil: v.optional(
    v.pipe(
      v.number(),
      v.check((n: number) => Number.isSafeInteger(n) && n >= 0, "not a time"),
    ),
  ),
});
export type Edit = v.InferOutput<typeof Edit>;

export type Item = {
  readonly id: ItemId;
  readonly url: WebUrl;
  readonly savedAt: Timestamp;
  /** Hub clock, in milliseconds. Compared with savedAt it shows how long a save was queued. */
  readonly receivedAt: number;
  readonly revision: Revision;
  readonly state: State;
  readonly title: string;
  readonly note: string;
  /** Comma separated, as typed. */
  readonly tags: string;
  /** What the page says about itself, filled in by unpacking. The owner's title comes first. */
  readonly pageTitle: string;
  readonly pageDescription: string;
  /** Whether the site lets another page show it in a frame. */
  readonly frames: boolean;
  /** How many screenshots there are. */
  readonly shots: number;
  /** Hub clock, in milliseconds. 0 until unpacked. */
  readonly unpackedAt: number;
  /** Hub clock. When the owner last decided on it, 0 while undecided. Counts towards the day. */
  readonly decidedAt: number;
  readonly laterUntil: number;
  /** The site said the page no longer exists. */
  readonly gone: boolean;
};

/**
 * A link that may act when opened, or that carries a secret: unsubscribing, confirming, resetting,
 * signing in. Nothing opens these on its own.
 */
export const isPrivateLink = (link: string): boolean => {
  if (!URL.canParse(link)) return true;
  const url = new URL(link);
  if (url.username !== "" || url.password !== "") return true;
  const acts =
    /(unsubscribe|optout|opt-out|verify|confirm|activate|reset|invite|logout|sign-?(in|out|up)|login|magic|oauth|auth)/i;
  if (acts.test(url.pathname)) return true;
  return ["token", "key", "code", "sig", "signature", "auth", "email", "password", "secret"].some(
    (name) => url.searchParams.has(name),
  );
};

/** Only an answer that the page does not exist. A refusal or a timeout may pass. */
export const isGone = (error: string | undefined): boolean =>
  /The site answered (404|410)\./.test(error ?? "");

/** What unpacking found behind a link. Each screenshot is a JPEG in base64. */
export const Preview = v.object({
  id: ItemId,
  title: text(500),
  description: text(2000),
  /** The words on the page, for search. */
  text: v.optional(text(20_000), ""),
  frames: v.boolean(),
  shots: v.pipe(
    v.array(
      v.pipe(
        v.string(),
        v.check((s: string) => s.length <= 300_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(s), "bad shot"),
      ),
    ),
    v.maxLength(3),
  ),
  /** Why nothing could be read. */
  error: v.optional(text(300)),
});
export type Preview = v.InferOutput<typeof Preview>;

/** Something the page saw: an action, or an error. Kept so that a fault can be traced afterwards. */
export const PageEvent = v.object({
  at: v.pipe(v.number(), v.safeInteger()),
  kind: v.pipe(v.string(), v.maxLength(40)),
  itemId: v.optional(ItemId),
  detail: v.pipe(v.string(), v.maxLength(2000)),
});
export type PageEvent = v.InferOutput<typeof PageEvent>;
