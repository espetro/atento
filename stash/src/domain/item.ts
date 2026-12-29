import * as v from "valibot";

/** Made by the device that saves, so a retried save is recognised instead of stored twice. */
export const ItemId = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{8,64}$/), v.brand("ItemId"));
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

export const Save = v.object({ id: ItemId, url: WebUrl, savedAt: Timestamp });
export type Save = v.InferOutput<typeof Save>;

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
