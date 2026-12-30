import type { Theme } from "../../domain/review.ts";

export const THEME_NAMES: Record<Theme, string> = {
  code: "Code",
  video: "Video",
  social: "Posts",
  jobs: "Jobs",
  things: "Things",
  reading: "Reading",
};

const SMALL = (
  "No One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen " +
  "Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen Twenty"
).split(" ");
export const spelled = (n: number): string => SMALL[n] ?? String(n);

export const count = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;
