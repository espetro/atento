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

export type Item = {
  readonly id: ItemId;
  readonly url: WebUrl;
  readonly savedAt: Timestamp;
  /** Hub clock, in milliseconds. Compared with savedAt it shows how long a save was queued. */
  readonly receivedAt: number;
  readonly revision: Revision;
};
