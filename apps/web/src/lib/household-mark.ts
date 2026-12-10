/**
 * A short mark of a household's contents (people, accounts, balances, exchange rates and the rest
 * of Current finances). Two marks differ when anything a simulation reads from the household
 * changed, so a cached result can be matched to the household it was worked out from.
 */

/** JSON with object keys in a fixed order, so the same contents always give the same text. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** A short mark of what a Monte Carlo run reads from the household. Not a secret, only a comparison. */
export function householdMark(household: object, finances: unknown): string {
  // The save time is set by the server after the contents are already what the run read.
  const text = canonical({ household: { ...household, updatedAt: undefined }, finances });
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${text.length}.${(h >>> 0).toString(36)}`;
}
