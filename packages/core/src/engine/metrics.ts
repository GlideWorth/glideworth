/**
 * Headline metrics: the ONE definition of spending, withdrawal rate and savings rate that every
 * page, the API, MCP and exports read, plus per-period metrics that depend on user settings. Pure.
 */
import type { UserSettings } from "../schema/progress-settings.js";
import type { ValueBasis } from "../schema/primitives.js";
import { type AccountPeriod, type PeriodResult, type ProjectionResult, toBasis } from "./types.js";

/** Period eligibility, independent of liquidity classification, balance or drawdown order.
 * Older projections omitted open on existing accounts. */
export function allowsWithdrawal(a: AccountPeriod): boolean {
  return a.open !== false && a.withdrawable;
}

/** First subsequent period allowing withdrawals from any of these accounts. The balance
 * may change or be spent in that period. This is not a prediction of proceeds. */
export function nextAccessPeriod(
  periods: readonly PeriodResult[],
  after: PeriodResult,
  ids: ReadonlySet<string>,
): PeriodResult | null {
  return (
    periods.find(
      (p) =>
        p.index > after.index &&
        p.accounts.some((a) => ids.has(a.accountId) && allowsWithdrawal(a)),
    ) ?? null
  );
}

/** Gross positive closing balances. A negative account cannot fund a draw (see drawdown.ts).
 * Neither debts nor the tax or penalty on a hypothetical withdrawal are deducted. */
export function withdrawableAccounts(p: PeriodResult, basis: ValueBasis, cashOnly = false): number {
  const amount = p.accounts.reduce(
    (sum, a) =>
      allowsWithdrawal(a) && (!cashOnly || a.category === "cash")
        ? sum + Math.max(0, a.closing)
        : sum,
    0,
  );
  return toBasis(amount, p, basis, "stock");
}

export function withdrawableCash(p: PeriodResult, basis: ValueBasis): number {
  return withdrawableAccounts(p, basis, true);
}

// ------------------------------------------------------------------------------------ spending

/** Which items count as spending (UserSettings.spending / SimulationOptions.spendingDefinition). */
export interface SpendingDefinition {
  includeTaxes: boolean;
  includeMortgage: boolean;
  includeMortgagePrincipal: boolean;
  includeConsumerDebtPrincipal: boolean;
}

/**
 * The default meaning of "spending": what leaves the household for living costs in a year. Every
 * expense actually paid, property running costs, and loan and debt payments in full (principal and
 * interest, because that is what the household pays), so the figure can be checked against a bank
 * statement. Not counted: taxes, money saved or invested, asset purchases (buying a home or car)
 * and lines marked "not spending".
 */
export const DEFAULT_SPENDING_DEFINITION: SpendingDefinition = {
  includeTaxes: false,
  includeMortgage: true,
  includeMortgagePrincipal: true,
  includeConsumerDebtPrincipal: true,
};

/**
 * Share of a loan payment (secured on a property) or debt payment that counts as spending under
 * `def`: 1 by default, the interest share when the definition leaves principal out, 0 for a
 * mortgage when mortgages are left out. `interest` and `payments` are the period's totals for that
 * loan or debt.
 */
export function loanPaymentSpendingShare(
  kind: "loan-payment" | "debt-payment",
  def: Pick<
    SpendingDefinition,
    "includeMortgage" | "includeMortgagePrincipal" | "includeConsumerDebtPrincipal"
  >,
  interest: number,
  payments: number,
): number {
  const interestShare = payments > 0 ? Math.min(1, interest / payments) : 1;
  if (kind === "loan-payment") {
    if (!def.includeMortgage) return 0;
    return def.includeMortgagePrincipal ? 1 : interestShare;
  }
  return def.includeConsumerDebtPrincipal ? 1 : interestShare;
}

/**
 * Spending in a period (see DEFAULT_SPENDING_DEFINITION), in `basis`. The engine works it out as
 * `totals.spending`; read it through here so every page converts it the same way.
 */
export function spendingIn(p: PeriodResult, basis: ValueBasis = "real"): number {
  return toBasis(p.totals.spending, p, basis, "flow");
}

/** The loan and debt payments paid in a period (part of its spending), in `basis`. */
export function loanPaymentsIn(p: PeriodResult, basis: ValueBasis = "real"): number {
  let s = 0;
  for (const e of p.expenses)
    if (
      (e.sourceKind === "loan-payment" || e.sourceKind === "debt-payment") &&
      e.spendingType !== "not-spending"
    )
      s += e.funded;
  return toBasis(s, p, basis, "flow");
}

// ------------------------------------------------------------------ retirement year selection

/**
 * Index of the first full year of retirement: the retirement year itself when retirement starts
 * with it, otherwise the year after (a June retirement is half salary, half drawdown). A short
 * first plan year (a plan starting in May) is skipped too. Null when the plan never retires or the
 * year is past the end.
 */
export function firstFullRetirementIndex(
  result: Pick<ProjectionResult, "periods" | "summary">,
): number | null {
  const { retirementYear, retirementMonth } = result.summary;
  if (retirementYear === null) return null;
  const i = result.periods.findIndex((p) => p.year === retirementYear);
  if (i < 0) return null;
  const p = result.periods[i]!;
  const startsWithYear = retirementMonth != null && retirementMonth <= p.startMonth;
  const idx = startsWithYear ? i : i + 1;
  for (let j = idx; j < result.periods.length; j++) if (result.periods[j]!.months === 12) return j;
  return idx < result.periods.length ? idx : null;
}

// ------------------------------------------------------------------------- withdrawal rate

/**
 * Withdrawal rate of a period: money taken out of invested savings (every non-cash account:
 * brokerage, retirement and pension accounts) during the period, divided by their balance at the
 * start of it. Cash accounts are left out of both sides; the home and other property never count.
 * Null when nothing was invested at the start. The engine stores it as `totals.withdrawalRate`.
 */
export function withdrawalRateOf(
  accounts: readonly { category: string; opening: number; withdrawals: number }[],
): number | null {
  let opening = 0;
  let withdrawn = 0;
  for (const a of accounts) {
    if (a.category === "cash") continue;
    opening += a.opening;
    withdrawn += a.withdrawals;
  }
  return opening > 0 ? withdrawn / opening : null;
}

/**
 * The headline withdrawal rate: the rate in the first full year of retirement that draws on
 * savings (a household living on pensions at first takes the first year it withdraws). Null when
 * the plan never retires or never withdraws.
 */
export function retirementWithdrawalRate(
  result: Pick<ProjectionResult, "periods" | "summary">,
): { rate: number; year: number; periodIndex: number } | null {
  const start = firstFullRetirementIndex(result);
  if (start === null) return null;
  for (let i = start; i < result.periods.length; i++) {
    const p = result.periods[i]!;
    const rate = p.totals.withdrawalRate;
    if (rate !== null && rate > 0) return { rate, year: p.year, periodIndex: i };
  }
  return null;
}

// --------------------------------------------------------------------------- savings rate

/**
 * Savings rate over several periods: what was saved out of take-home pay divided by take-home pay,
 * both summed in today's money (`totals.savedFromIncome` / `totals.afterTaxIncome`, the engine's
 * per-year definition: contributions less withdrawals, without sale proceeds, inheritances or
 * windfalls, out of income after tax). For a single period it equals `totals.savingsRate`. Null
 * when there was no take-home pay.
 */
export function savingsRateOver(periods: readonly PeriodResult[]): number | null {
  let saved = 0;
  let income = 0;
  for (const p of periods) {
    if (p.totals.afterTaxIncome === undefined) continue;
    saved += toBasis(p.totals.savedFromIncome ?? 0, p, "real", "flow");
    income += toBasis(p.totals.afterTaxIncome, p, "real", "flow");
  }
  return income > 0 ? saved / income : null;
}

/**
 * Savings rate across the working years (every year before the retirement year; the whole plan
 * when it never retires). Retirement years are left out: counting them as 0% would make every
 * plan look like it saves less than it does.
 */
export function savingsRateWhileWorking(
  result: Pick<ProjectionResult, "periods" | "summary">,
): number | null {
  const ry = result.summary.retirementYear;
  const working = ry === null ? result.periods : result.periods.filter((p) => p.year < ry);
  return savingsRateOver(working);
}

// ------------------------------------------------------------------------ effective tax rate

/**
 * Effective tax rate of a period under the user's definition (UserSettings.effectiveTaxRate):
 * local and payroll taxes optionally excluded, property taxes optionally included, and the
 * denominator gross income plus the optional non-taxable inflows (`income`): tax-free income lines,
 * withdrawals from cash / taxable / tax-free accounts (principal, approximately) and asset sale
 * proceeds. Null when the denominator is zero.
 */
export function effectiveTaxRate(
  p: PeriodResult,
  def?: Partial<UserSettings["effectiveTaxRate"]>,
): number | null {
  const includeLocal = def?.includeLocal ?? true;
  const includePayroll = def?.includePayroll ?? true;
  const includeProperty = def?.includeProperty ?? false;
  let taxes = p.taxes.total;
  for (const l of p.taxes.lines) {
    const local = l.kind === "local" || l.jurisdictionId.startsWith("us-local");
    if (!includeLocal && local) taxes -= l.amount;
    else if (!includePayroll && (l.kind === "payroll" || l.kind === "self-employment"))
      taxes -= l.amount;
  }
  if (includeProperty)
    for (const e of p.expenses) if (e.sourceId.endsWith(":property-tax")) taxes += e.funded;
  let denom = p.taxes.grossIncome;
  const inc = def?.income;
  if (inc?.taxFreeDistributions)
    for (const i of p.income)
      if (i.taxCharacter === "tax-free" && i.sourceKind !== "asset-sale") denom += i.amount;
  if (inc?.nonTaxableSaleProceeds)
    for (const i of p.income) if (i.sourceKind === "asset-sale") denom += i.amount;
  if (inc?.nonTaxableCapitalWithdrawals)
    for (const a of p.accounts)
      if (
        a.category === "cash" ||
        a.category === "taxable" ||
        a.category === "tax-free" ||
        a.category === "crypto"
      )
        denom += a.withdrawals;
  return denom > 0 ? taxes / denom : null;
}
