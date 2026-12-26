/**
 * Today's value of a foreign-currency amount in the household's base currency, and the words for what has none.
 * Pass the merged table (`mergeFxRates`: household rates, plan pairs replacing them), the same table the
 * projection uses at the plan start. A missing pair converts to nothing here — never 1:1 — and is flagged beside
 * the total. Totals of Current finances come from core's `financesPosition`, which follows the same rule.
 */
import { type FxRate, fxRateTo, type UnpricedHolding } from "@glideworth/core";

/** `amount` (in `currency`) in base currency, or null when no pair converts it. */
export function toBase(
  amount: number,
  currency: string | undefined,
  base: string,
  rates: readonly FxRate[] = [],
): number | null {
  const rate = fxRateTo(rates, currency, base);
  return rate === null ? null : amount * rate;
}

/** The sentence shown under a net-worth total that left `holdings` out. */
export function unconvertedSentence(
  holdings: readonly UnpricedHolding[],
  base: string,
  format: (amount: number, currency: string) => string,
): string | null {
  if (!holdings.length) return null;
  const parts = holdings.map((h) => {
    const text = format(Math.abs(h.amount), h.currency);
    return h.amount < 0 ? `−${text}` : text;
  });
  const codes = holdings.map((h) => h.currency).join(" and ");
  const be = holdings.length === 1 ? "is" : "are";
  const verb = holdings.length === 1 ? "has" : "have";
  return `${parts.join(" and ")} ${be} not included: ${codes} ${verb} no exchange rate to ${base}.`;
}
