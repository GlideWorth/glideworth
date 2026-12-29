/**
 * What a household has and owes today, in its own currency.
 *
 * The one place that adds up Current Finances. The rules a caller would otherwise have to know:
 *   - archived items do not count;
 *   - a loan on a real asset is a liability in the asset's currency;
 *   - foreign amounts convert at today's rate (household pairs, a plan's own pairs replacing them);
 *   - a holding in a currency with no rate is left out and listed in `unpriced`, never counted 1:1. The
 *     engine refuses to project such a plan, so a caller should show what was left out;
 *   - what counts as liquid is the engine's rule (`isLiquid`) at the as-of month.
 */
import { fxRateTo } from "../currency/item-money.js";
import { type AccessContext, isLiquid } from "../engine/accounts.js";
import { accountInfo } from "../engine/context.js";
import { parseMonth } from "../engine/dates.js";
import type { DrawdownCategory } from "../schema/accounts.js";
import { type FxRate, mergeFxRates } from "../schema/assumptions.js";
import type { Household } from "../schema/household.js";
import type { CurrentFinances } from "../schema/plan.js";
import type { ProgressSnapshot } from "../schema/progress-settings.js";
import { createDefaultTaxRegistry } from "../tax/registry.js";

type Balances = Pick<CurrentFinances, "asOf" | "accounts" | "realAssets" | "debts" | "fxRates">;
type Owners = Pick<Household, "currency" | "people" | "dependents" | "location">;

export interface UnpricedHolding {
  currency: string;
  /** Net amount left out of the totals, in `currency` (debts and loans are negative). */
  amount: number;
}

/** Totals in the household currency. */
export interface FinancesPosition {
  accounts: number;
  realAssets: number;
  loans: number;
  debts: number;
  /** accounts + realAssets */
  assets: number;
  /** loans + debts */
  liabilities: number;
  netWorth: number;
  /** What could be drawn on this month, less debts and the loans that count against it. */
  liquid: number;
  /** Categories that hold anything; loans and debts are positive. */
  byCategory: Partial<Record<DrawdownCategory | "debt" | "loans", number>>;
  /** Net worth by owner id (`joint` for joint items). */
  byOwner: Record<string, number>;
  /** Currencies with no rate, and what was left out. Empty when the totals are complete. */
  unpriced: UnpricedHolding[];
}

const registry = createDefaultTaxRegistry();

/** The engine's account-access rules, asked about today. A milestone has no month outside a plan. */
function accessToday(household: Owners, asOf: number): AccessContext {
  return {
    registry,
    household,
    start: asOf,
    endExclusive: Number.POSITIVE_INFINITY,
    people: household.people.map((p) => ({
      id: p.id,
      role: p.role,
      name: p.name,
      birth: parseMonth(p.birthMonth),
    })),
    deceased: new Set(),
    milestones: { get: () => ({ def: { enabled: true }, month: undefined }) },
  };
}

/** @param planRates a plan's own exchange rates (`plan.assumptions.fxRates`), when the figure is about one. */
export function financesPosition(
  finances: Balances,
  household: Owners,
  planRates?: readonly FxRate[],
): FinancesPosition {
  const rates = mergeFxRates(finances.fxRates, planRates);
  const unpriced = new Map<string, number>();
  /** Base-currency value; `sign` is -1 for what is owed, so what is left out nets the same way. */
  const inBase = (amount: number, currency: string | undefined, sign: 1 | -1 = 1): number => {
    const rate = fxRateTo(rates, currency, household.currency);
    if (rate !== null) return amount * rate;
    if (currency && amount) unpriced.set(currency, (unpriced.get(currency) ?? 0) + sign * amount);
    return 0;
  };
  const byCategory: FinancesPosition["byCategory"] = {};
  const count = (category: keyof typeof byCategory, value: number) => {
    if (value) byCategory[category] = (byCategory[category] ?? 0) + value;
  };
  const byOwner: Record<string, number> = {};
  const own = (owner: string, value: number) => {
    byOwner[owner] = (byOwner[owner] ?? 0) + value;
  };
  const start = parseMonth(finances.asOf);
  const access = accessToday(household, start);

  let accounts = 0;
  let liquid = 0;
  for (const a of finances.accounts) {
    if (a.archived) continue;
    const info = accountInfo(a);
    const value = inBase(a.balance, a.currency);
    accounts += value;
    count(info.drawdown, value);
    own(a.owner, value);
    const rules = { def: a, info, behaviour: a.behaviour, owner: a.owner };
    if (isLiquid(access, rules, { bounds: { start } })) liquid += value;
  }
  let realAssets = 0;
  let loans = 0;
  for (const r of finances.realAssets) {
    if (r.archived) continue;
    const value = inBase(r.currentValue, r.currency);
    const loan = inBase(r.loan?.balance ?? 0, r.currency, -1);
    realAssets += value;
    loans += loan;
    count("real-assets", value);
    count("loans", loan);
    own(r.owner, value - loan);
    if (!r.behaviour.excludeLoanFromLiquidNetWorth) liquid -= loan;
  }
  let debts = 0;
  for (const d of finances.debts) {
    if (d.archived) continue;
    const owed = inBase(d.balance, d.currency, -1);
    debts += owed;
    count("debt", owed);
    own(d.owner, -owed);
    liquid -= owed;
  }
  const assets = accounts + realAssets;
  const liabilities = loans + debts;
  return {
    accounts,
    realAssets,
    loans,
    debts,
    assets,
    liabilities,
    netWorth: assets - liabilities,
    liquid,
    byCategory,
    byOwner,
    unpriced: [...unpriced]
      .map(([currency, amount]) => ({ currency, amount }))
      .sort((a, b) => a.currency.localeCompare(b.currency)),
  };
}

/** A saved quote takes precedence over the household spot rate for legacy points. */
export function historyBalanceInBase(
  balance: number,
  recordedRate: number | undefined,
  fallbackRate: number,
): number {
  return balance * (recordedRate ?? fallbackRate);
}

/** A progress snapshot of today's balances: the position's totals, and each balance in its own currency. */
export function snapshotOfFinances(
  finances: Balances,
  household: Owners,
): Pick<
  ProgressSnapshot,
  "netWorth" | "assets" | "liabilities" | "byCategory" | "accounts" | "realAssets" | "debts"
> {
  const { netWorth, assets, liabilities, byCategory } = financesPosition(finances, household);
  const live = <T extends { archived?: boolean | undefined }>(items: readonly T[]) =>
    items.filter((x) => !x.archived);
  return {
    netWorth,
    assets,
    liabilities,
    byCategory,
    accounts: live(finances.accounts).map((a) => ({
      accountId: a.id,
      balance: a.balance,
      currency: a.currency ?? household.currency,
      rateToBase: fxRateTo(finances.fxRates, a.currency, household.currency) ?? undefined,
    })),
    realAssets: live(finances.realAssets).map((r) => ({
      assetId: r.id,
      value: r.currentValue,
      loanBalance: r.loan?.balance ?? 0,
    })),
    debts: live(finances.debts).map((d) => ({ debtId: d.id, balance: d.balance })),
  };
}
