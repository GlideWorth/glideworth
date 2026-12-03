/**
 * The money fields of household accounts, real assets and debts, split by the currency the engine reads them in.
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
 * `test/item-money.test.ts` walks the Account, RealAsset and Debt schemas and fails when a numeric field is in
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
