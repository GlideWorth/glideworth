/**
 * FX helpers. Foreign-currency accounts, assets and debts are converted to the household's base currency with
 * `CurrentFinances.fxRates` (rate as of `asOf`; the engine applies any drift). A pair may be given in either
 * direction.
 */
import type { CurrentFinances, FxRate } from "@glideworth/core";

/** Base-currency units per 1 unit of `currency`, or null when no direct or inverse pair exists. */
export function fxRateTo(
  rates: readonly FxRate[] | undefined,
  currency: string | undefined,
  base: string,
): number | null {
  if (!currency || currency === base) return 1;
  const direct = rates?.find((r) => r.from === currency && r.to === base);
  if (direct) return direct.rate;
  const inverse = rates?.find((r) => r.from === base && r.to === currency);
  return inverse ? 1 / inverse.rate : null;
}

/**
 * A converter into the base currency. A missing pair converts at 1 (the engine refuses such a plan with a
 * clear error; totals for display should not fail because of it): `missing` lists the currencies affected.
 */
export function baseConverter(finances: Pick<CurrentFinances, "fxRates">, base: string) {
  const missing = new Set<string>();
  const convert = (amount: number, currency: string | undefined): number => {
    const r = fxRateTo(finances.fxRates, currency, base);
    if (r === null) {
      if (currency) missing.add(currency);
      return amount;
    }
    return amount * r;
  };
  return { convert, missing };
}

/**
 * A household's current totals in its base currency: accounts, real assets and liabilities (debts plus loans on
 * real assets, a loan being in its asset's currency), archived items left out. `missingFxRates` lists the
 * currencies without a rate; their amounts are counted at 1, as `baseConverter` does.
 */
export function householdTotals(
  finances: Pick<CurrentFinances, "fxRates" | "accounts" | "realAssets" | "debts">,
  base: string,
) {
  const { convert, missing } = baseConverter(finances, base);
  let accounts = 0;
  for (const a of finances.accounts) if (!a.archived) accounts += convert(a.balance, a.currency);
  let realAssets = 0;
  let liabilities = 0;
  for (const r of finances.realAssets) {
    if (r.archived) continue;
    realAssets += convert(r.currentValue, r.currency);
    liabilities += convert(r.loan?.balance ?? 0, r.currency);
  }
  for (const d of finances.debts) if (!d.archived) liabilities += convert(d.balance, d.currency);
  return {
    accounts,
    realAssets,
    liabilities,
    netWorth: accounts + realAssets - liabilities,
    missingFxRates: [...missing],
  };
}

/**
 * Units of `to` per 1 unit of `from`: a stored pair between the two (either direction) or, failing that, through
 * the base currency when both have a rate to it. Null when no such route exists; never a fallback of 1.
 */
export function fxRateBetween(
  rates: readonly FxRate[] | undefined,
  from: string,
  to: string,
  base: string,
): number | null {
  if (from === to) return 1;
  const direct = rates?.find((r) => r.from === from && r.to === to);
  if (direct) return direct.rate;
  const inverse = rates?.find((r) => r.from === to && r.to === from);
  if (inverse) return 1 / inverse.rate;
  const a = fxRateTo(rates, from, base);
  const b = fxRateTo(rates, to, base);
  return a === null || b === null ? null : a / b;
}
