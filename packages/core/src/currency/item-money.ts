/**
 * The money fields of household accounts, real assets and debts (and of income and expense events), split by the
 * currency the engine reads them in. The API's `convertCurrency` household operation and the web app's
 * "change currency" choice both convert through `convertItemMoney` over these lists, so they convert the same
 * fields.
 *
 * Paths are dot-separated; `[]` stands for every element of an array. A path that is absent on an item (an optional
 * field, or another variant of a union such as a cost given as a rate) is simply skipped.
 *
 * - `ITEM_CURRENCY_MONEY`: amounts in the item's own `currency` (the household currency when unset). The engine
 *   multiplies them by the item's exchange rate. `convertCurrency` converts exactly these.
 * - `HOUSEHOLD_CURRENCY_MONEY`: amounts the engine reads in the household currency whatever the item's currency
 *   (it compares them with already-converted values or uses them as they are). Converting them would change the
 *   projection, so `convertCurrency` leaves them and says so.
 *
 * `apps/api/test/household-convert-currency.test.ts` walks the Account, RealAsset and Debt schemas and fails when a numeric field is in
 * neither list nor in its list of non-money numbers (rates, shares, ages, month offsets), so a new money field
 * has to be placed here before it can ship.
 */
export const CONVERTIBLE_KINDS = ["account", "realAsset", "debt"] as const;
export type ConvertibleKind = (typeof CONVERTIBLE_KINDS)[number];

export interface MoneyPath {
  path: string;
  /** Only money when this holds (a schedule whose points are amounts rather than multipliers or rates). */
  when?: (item: Record<string, unknown>) => boolean;
}

/** Asset cost paths: a cost given as an amount per year or per month (a percentage of value has no amount). */
const assetCost = (at: string) => `${at}.amount.value`;

export const ITEM_CURRENCY_MONEY: Record<ConvertibleKind, readonly MoneyPath[]> = {
  account: [{ path: "balance" }, { path: "costBasis" }, { path: "contributionBasis" }],
  realAsset: [
    { path: "currentValue" },
    { path: "purchasePrice" },
    { path: "loan.balance" },
    { path: "loan.monthlyPayment.value" },
    { path: "valuations[].value" },
    { path: assetCost("behaviour.propertyTax.cost") },
    { path: assetCost("behaviour.maintenance") },
    { path: assetCost("behaviour.insurance") },
    { path: assetCost("behaviour.improvements") },
    { path: assetCost("behaviour.hoa") },
    { path: assetCost("behaviour.rental.income") },
    { path: assetCost("behaviour.rental.management") },
  ],
  debt: [
    { path: "balance" },
    { path: "monthlyPayment.value" },
    { path: "behaviour.monthlyPaymentOverride.value" },
  ],
};

const appreciationInAmounts = (item: Record<string, unknown>) =>
  (get(item, "behaviour.appreciation.valueKind") as unknown) === "amount";

export const HOUSEHOLD_CURRENCY_MONEY: Record<ConvertibleKind, readonly MoneyPath[]> = {
  account: [
    { path: "behaviour.fees.amount.value" },
    { path: "behaviour.distributions.alreadyTakenThisYear" },
    { path: "behaviour.distributions.points[].value" },
    { path: "behaviour.sepp.customAmount.value" },
  ],
  realAsset: [
    { path: "behaviour.appreciation.points[].value", when: appreciationInAmounts },
    { path: "behaviour.appreciationLimit.max" },
    { path: "behaviour.appreciationLimit.min" },
    { path: "behaviour.propertyTax.assessedValue.amount" },
    { path: "behaviour.rental.taxSettings.buildingValue" },
  ],
  debt: [{ path: "behaviour.balanceChange.min" }, { path: "behaviour.balanceChange.max" }],
};

/** The value at a plain dotted path (no `[]`), or undefined. */
function get(obj: unknown, path: string): unknown {
  let cur = obj;
  for (const seg of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/** One number found at a path: its concrete location ("valuations.0.value") and a setter. */
export interface MoneyLeaf {
  at: string;
  value: number;
  set: (v: number) => void;
}

/** Every number at the path pattern in `obj`. */
export function moneyLeaves(obj: unknown, pattern: string): MoneyLeaf[] {
  const out: MoneyLeaf[] = [];
  const walk = (cur: unknown, segs: string[], at: string[]) => {
    if (cur === null || typeof cur !== "object") return;
    const [head, ...rest] = segs;
    if (head === undefined) return;
    if (head.endsWith("[]")) {
      const arr = (cur as Record<string, unknown>)[head.slice(0, -2)];
      if (!Array.isArray(arr)) return;
      arr.forEach((el, i) => walk(el, rest, [...at, head.slice(0, -2), String(i)]));
      return;
    }
    const holder = cur as Record<string, unknown>;
    if (rest.length) return walk(holder[head], rest, [...at, head]);
    const v = holder[head];
    if (typeof v === "number")
      out.push({ at: [...at, head].join("."), value: v, set: (x) => (holder[head] = x) });
  };
  walk(obj, pattern.split("."), []);
  return out;
}

/** The leaves of a list of money paths present on `item`, skipping paths whose `when` does not hold. */
export function leavesOf(item: Record<string, unknown>, paths: readonly MoneyPath[]): MoneyLeaf[] {
  return paths.filter((p) => !p.when || p.when(item)).flatMap((p) => moneyLeaves(item, p.path));
}

/** Whether a JSON merge patch sets the path (for an array, setting the array sets every element). */
export function patchSets(changes: unknown, pattern: string): boolean {
  let cur = changes;
  for (const seg of pattern.split(".")) {
    if (cur === null || typeof cur !== "object") return false;
    if (seg.endsWith("[]"))
      return Array.isArray((cur as Record<string, unknown>)[seg.slice(0, -2)]);
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur !== undefined && cur !== null;
}

/** Major units to 2 decimals. */
export const roundMoney = (v: number) => Math.round(v * 100) / 100;

/** The per-item settings map in a plan for a kind of item. */
export const PLAN_SETTINGS_KEY = {
  account: "accountSettings",
  realAsset: "realAssetSettings",
  debt: "debtSettings",
} as const satisfies Record<ConvertibleKind, string>;

/**
 * Income and expense events: the amounts the engine reads in the event's own `currency` (its amount, a cap or
 * floor on it, and a schedule of amounts), multiplied by the exchange rate for the month. Other amounts on an
 * event (a defined-benefit pension's contribution or payout, a Social Security estimate, Medicare premiums) are
 * read in the household currency and are not listed.
 */
export const EVENT_KINDS = ["income", "expense"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
const scheduleInAmounts = (item: Record<string, unknown>) =>
  (get(item, "change.valueKind") as unknown) === "amount";
const EVENT_MONEY: readonly MoneyPath[] = [
  { path: "amount.value" },
  { path: "changeLimit.max" },
  { path: "changeLimit.min" },
  { path: "change.points[].value", when: scheduleInAmounts },
];
export const EVENT_CURRENCY_MONEY: Record<EventKind, readonly MoneyPath[]> = {
  income: EVENT_MONEY,
  expense: EVENT_MONEY,
};

/** The amounts held in an item's own currency, for any kind with a currency. */
export function itemCurrencyMoney(kind: ConvertibleKind | EventKind): readonly MoneyPath[] {
  return kind === "income" || kind === "expense"
    ? EVENT_CURRENCY_MONEY[kind]
    : ITEM_CURRENCY_MONEY[kind];
}

/** Whether an item holds any non-zero amount in its own currency (a change of currency then matters). */
export function hasItemCurrencyMoney(kind: ConvertibleKind | EventKind, item: object): boolean {
  return leavesOf(item as Record<string, unknown>, itemCurrencyMoney(kind)).some(
    (l) => l.value !== 0,
  );
}

export interface ConvertedAmount {
  /** Concrete location, e.g. "loan.balance" or "valuations.0.value". */
  at: string;
  from: number;
  to: number;
}

/**
 * A copy of `item` with every amount in its own currency multiplied by `rate` (units of the new currency per 1
 * unit of the old) and rounded to the cent. Amounts read in the household currency are left as they are, and
 * `currency` itself is not touched: the caller sets it.
 */
export function convertItemMoney<T extends object>(
  kind: ConvertibleKind | EventKind,
  item: T,
  rate: number,
): { item: T; converted: ConvertedAmount[] } {
  const copy = JSON.parse(JSON.stringify(item)) as T;
  const converted = leavesOf(copy as Record<string, unknown>, itemCurrencyMoney(kind)).map(
    (leaf) => {
      const to = roundMoney(leaf.value * rate);
      leaf.set(to);
      return { at: leaf.at, from: leaf.value, to };
    },
  );
  return { item: copy, converted };
}

/** A stored exchange rate, as far as these helpers need it (an `FxRate` or its input). */
type FxPair = { from: string; to: string; rate: number; annualDrift?: number | undefined };

/** Base-currency units per 1 unit of `currency` (a direct or inverse pair), or null when there is none. */
export function fxRateTo(
  rates: readonly FxPair[] | undefined,
  currency: string | undefined,
  base: string,
): number | null {
  if (!currency || currency === base) return 1;
  const direct = rates?.find((r) => r.from === currency && r.to === base);
  // A rate being typed can be 0 for a moment; it converts nothing, like a missing one.
  if (direct && direct.rate > 0) return direct.rate;
  const inverse = rates?.find((r) => r.from === base && r.to === currency);
  return inverse && inverse.rate > 0 ? 1 / inverse.rate : null;
}

/**
 * Units of `to` per 1 unit of `from`: a stored pair between the two (either direction) or, failing that, through
 * the base currency when both have a rate to it. Null when no such route exists; never a fallback of 1.
 */
export function fxRateBetween(
  rates: readonly FxPair[] | undefined,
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
