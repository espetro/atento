/** Used by the generated queries.ts. SQLite can hold what a type does not promise, so each value is checked. */
export const asText = (value: unknown): string => {
  if (typeof value !== "string") throw new Error("The library holds something that is not text.");
  return value;
};

export const asInteger = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error("The library holds something that is not a whole number.");
  }
  return value;
};
