import {
  allowsWithdrawal,
  formatMonth as monthDate,
  nextAccessPeriod,
  parseMonth,
  type PeriodResult,
  type ProjectionResult,
  type ValueBasis,
  withdrawableAccounts,
  withdrawableCash,
} from "@glideworth/core";
import { formatMonth } from "./format";
import { type BalanceMetric, conv, total } from "./money";

export const BALANCE_LABELS: Record<BalanceMetric, string> = {
  netWorth: "Total net worth",
  liquidNetWorth: "Liquid net worth",
  withdrawableAccounts: "Withdrawable accounts",
  withdrawableCash: "Withdrawable cash",
};

export const BALANCE_DEFINITIONS: Record<BalanceMetric, string> = {
  netWorth: "All assets, including property and restricted accounts, less all debts.",
  liquidNetWorth:
    "Accounts counted as liquid under plan rules, less debts and included property loans. Withdrawal rules can differ.",
  withdrawableAccounts:
    "Positive balances in open accounts that allow withdrawals, including investments and cash, before taxes or penalties. Debts are not deducted.",
  withdrawableCash: "The cash portion of withdrawable accounts, before taxes or penalties.",
};

export function balancesAtClose(p: PeriodResult, basis: ValueBasis): Record<BalanceMetric, number> {
  return {
    netWorth: total(p, "netWorth", basis),
    liquidNetWorth: total(p, "liquidNetWorth", basis),
    withdrawableAccounts: withdrawableAccounts(p, basis),
    withdrawableCash: withdrawableCash(p, basis),
  };
}

export function closingMonth(p: PeriodResult) {
  return monthDate(parseMonth(p.startMonth) + p.months - 1);
}

export function periodDates(p: PeriodResult, locale: string) {
  if (p.months === 12 && p.startMonth.endsWith("-01")) return String(p.year);
  const start = formatMonth(p.startMonth, locale);
  return p.months === 1 ? start : `${start}–${formatMonth(closingMonth(p), locale)}`;
}

/** Only follow accounts with positive restricted balances in the selected period.
 * Shortfall is a flow. Never annualise it or apply one year's price index to the sum. */
export function fundingGap(result: ProjectionResult, p: PeriodResult, basis: ValueBasis) {
  if (p.status !== "shortfall") return null;
  const locked = p.accounts.filter((a) => !allowsWithdrawal(a) && a.closing > 0);
  if (!locked.length) return null;
  const access = nextAccessPeriod(result.periods, p, new Set(locked.map((a) => a.accountId)));
  return {
    restricted: conv(
      p,
      locked.reduce((sum, a) => sum + a.closing, 0),
      basis,
      "stock",
    ),
    shortfall: total(p, "shortfall", basis),
    access,
    beforeAccess: access
      ? result.periods.reduce(
          (sum, q) =>
            q.index >= p.index && q.index < access.index ? sum + total(q, "shortfall", basis) : sum,
          0,
        )
      : null,
  };
}

export function fundingNote(
  result: ProjectionResult,
  basis: ValueBasis,
  f: { locale: string; money: (n: number) => string },
  p = result.periods.find((q) => q.status === "shortfall"),
) {
  if (!p) return null;
  const gap = fundingGap(result, p, basis);
  if (!gap) return null;
  const start = `In ${periodDates(p, f.locale)}, ${f.money(gap.shortfall)} is unfunded. Restricted accounts hold ${f.money(gap.restricted)} at period end.`;
  if (!gap.access || gap.beforeAccess === null)
    return `${start} No later access to those accounts is projected.`;
  const residual =
    gap.access.status === "shortfall"
      ? ` A further ${f.money(total(gap.access, "shortfall", basis))} is unfunded in that period.`
      : "";
  const until =
    gap.access.index === p.index + 1
      ? ""
      : ` Shortfalls from ${formatMonth(p.startMonth, f.locale)} through ${formatMonth(monthDate(parseMonth(gap.access.startMonth) - 1), f.locale)} total ${f.money(gap.beforeAccess)}.`;
  return `${start}${until} The next period allowing withdrawals from any of them is ${periodDates(gap.access, f.locale)}.${residual}`;
}
