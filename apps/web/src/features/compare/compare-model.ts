/** Compare: which plans to open, metrics per plan, and an attribution of the end-net-worth difference. */

import {
  financialIndependence,
  type Plan,
  type ProjectionResult,
  retirementWithdrawalRate,
  savingsRateWhileWorking,
  spendingIn,
  type ValueBasis,
  withdrawableAccounts,
} from "@glideworth/core";
import { formatMonth } from "../../lib/format";
import { balancesAtClose, closingMonth, periodDates } from "../../lib/liquidity";
import { type BalanceMetric, conv, total } from "../../lib/money";

export interface CompareCandidateRef {
  id: string;
  /** Set when this plan is a branch of another plan in the household. */
  parentPlanId?: string | undefined;
}

/**
 * Plans to select when Compare opens. The first id is the baseline.
 * A branch is shown against its parent, so the parent stays the baseline and the diffs describe
 * what the branch changes. An explicit pair (a what-if sent here from Insights) is kept as given.
 */
export function defaultCompareIds(
  candidates: readonly CompareCandidateRef[],
  activeId: string | undefined,
  preset: readonly string[],
): string[] {
  const known = new Set(candidates.map((c) => c.id));
  const fromPreset = [...new Set(preset.filter((id) => known.has(id)))];
  if (fromPreset.length >= 2) return fromPreset.slice(0, 4);
  const active = activeId && known.has(activeId) ? activeId : candidates[0]?.id;
  if (!active) return [];
  const parent = candidates.find((c) => c.id === active)?.parentPlanId;
  if (parent && known.has(parent) && parent !== active) return [parent, active];
  const second = candidates.find((c) => c.id !== active)?.id;
  return second ? [active, second] : [active];
}

export type CompareMetric = BalanceMetric | "spending" | "income" | "taxes";

export function isBalance(metric: CompareMetric): metric is BalanceMetric {
  return metric !== "spending" && metric !== "income" && metric !== "taxes";
}

/** A partial year can share its start year with the next fiscal year. Align stocks
 * on their closing month and flows only across matching periods. */
export function compareSeries(
  results: (ProjectionResult | undefined)[],
  metric: CompareMetric,
  basis: ValueBasis,
  locale: string,
) {
  const balance = isBalance(metric);
  const labels = new Map<string, string>();
  const series = results.map((r) => {
    const values = new Map<string, number>();
    for (const p of r?.periods ?? []) {
      const end = closingMonth(p);
      const key = balance ? end : end + p.startMonth;
      if (!labels.has(key))
        labels.set(key, balance ? formatMonth(end, locale) : periodDates(p, locale));
      values.set(key, balance ? balancesAtClose(p, basis)[metric] : total(p, metric, basis));
    }
    return values;
  });
  const keys = [...labels.keys()].sort();
  return {
    labels: keys.map((k) => labels.get(k)!),
    values: series.map((s) => keys.map((k) => s.get(k) ?? null)),
  };
}

export interface CompareMetrics {
  endNetWorthReal: number;
  endAccessibleReal: number;
  firstWithdrawalYear: number | null;
  peakNetWorthReal: number;
  retirementYear: number | null;
  fiYear: number | null;
  firstShortfallYear: number | null;
  totalShortfallReal: number;
  lifetimeTaxesReal: number;
  lifetimeSpendingReal: number;
  /** Savings rate across the working years (core `savingsRateWhileWorking`). */
  workingSavingsRate: number | null;
  /** Withdrawal rate in the first full year of retirement (core `retirementWithdrawalRate`). */
  firstWithdrawalRate: number | null;
}

/** `plan` and `people` let the financial-independence year find its milestones by kind. */
export function compareMetrics(
  r: ProjectionResult,
  plan?: Pick<Plan, "milestones">,
  people?: readonly { id: string; role?: string }[],
): CompareMetrics {
  const last = r.periods.at(-1);
  const withdrawal = retirementWithdrawalRate(r);
  return {
    endAccessibleReal: last ? withdrawableAccounts(last, "real") : 0,
    firstWithdrawalYear: withdrawal?.year ?? null,
    endNetWorthReal: r.summary.endNetWorthReal,
    peakNetWorthReal: Math.max(...r.periods.map((p) => total(p, "netWorth", "real"))),
    retirementYear: r.summary.retirementYear,
    fiYear: financialIndependence(r, { milestones: plan?.milestones, people }).year,
    firstShortfallYear: r.summary.firstShortfallYear,
    totalShortfallReal: r.periods.reduce((s, p) => s + total(p, "shortfall", "real"), 0),
    lifetimeTaxesReal: r.summary.lifetimeTaxesReal,
    lifetimeSpendingReal: r.periods.reduce((s, p) => s + spendingIn(p, "real"), 0),
    workingSavingsRate: savingsRateWhileWorking(r),
    firstWithdrawalRate: withdrawal?.rate ?? null,
  };
}

export interface AttributionPart {
  label: string;
  value: number;
}

/**
 * Accounting attribution of the difference in final net worth (today's money): every unit is
 * income in, minus spending, minus taxes, plus investment returns, plus property and debt
 * changes. Each part is (other − base) summed over the plan in today's money; the residual is
 * shown as "Timing & other" so the parts always add up to the total difference.
 */
export function attributeDifference(
  base: ProjectionResult,
  other: ProjectionResult,
): { total: number; parts: AttributionPart[] } {
  const sum = (r: ProjectionResult, pick: (p: ProjectionResult["periods"][number]) => number) =>
    r.periods.reduce((s, p) => s + conv(p, pick(p), "real", "flow"), 0);
  const growth = (p: ProjectionResult["periods"][number]) =>
    p.accounts.reduce((s, a) => s + a.growth + a.dividends - a.fees, 0);
  const parts: AttributionPart[] = [
    {
      label: "Income",
      value: sum(other, (p) => p.totals.income) - sum(base, (p) => p.totals.income),
    },
    {
      // Every outgoing, purchases and unfunded amounts included: wider than Spending.
      label: "Spending and purchases",
      value: -(sum(other, (p) => p.totals.expenses) - sum(base, (p) => p.totals.expenses)),
    },
    {
      label: "Taxes",
      value: -(sum(other, (p) => p.totals.taxes) - sum(base, (p) => p.totals.taxes)),
    },
    { label: "Investment returns", value: sum(other, growth) - sum(base, growth) },
  ];
  const total = other.summary.endNetWorthReal - base.summary.endNetWorthReal;
  const explained = parts.reduce((s, p) => s + p.value, 0);
  parts.push({ label: "Timing, property & other", value: total - explained });
  return { total, parts: parts.filter((p) => Math.abs(p.value) > 0.5) };
}

/** Actual periods with earnings, including later returns to work. A pay year is not a retirement date. */
export function workSummary(
  r: ProjectionResult,
  people: readonly { id: string; name: string }[],
  hidden: boolean,
): string {
  const last = new Map<string, number>();
  for (const p of r.periods)
    for (const l of p.income) {
      if (l.amount > 0 && (l.taxCharacter === "wage" || l.taxCharacter === "self-employment"))
        last.set(l.owner, p.year);
    }
  const names = people.flatMap((p, i) =>
    last.has(p.id) ? [`${hidden ? "Person " + (i + 1) : p.name} ${last.get(p.id)}`] : [],
  );
  if (last.has("joint")) names.push(`Joint ${last.get("joint")}`);
  if (!last.size) return "No projected earnings.";
  const finalYear = Math.max(...last.values());
  const next = r.periods.find((p) => p.year > finalYear && p.months === 12);
  return (
    `Last year with earnings: ${names.join(", ")}.` +
    (next ? ` No household earnings from ${next.year}.` : "")
  );
}

export function tradeoff(
  base: CompareMetrics,
  other: CompareMetrics,
  money: (v: number) => string,
): string {
  const change = (a: number, b: number) => {
    const d = b - a;
    return Math.abs(d) < 0.5
      ? `${money(b)} (unchanged)`
      : `${money(b)} (${money(Math.abs(d))} ${d > 0 ? "more" : "less"})`;
  };
  const gap = (m: CompareMetrics) => m.firstShortfallYear ?? "none";
  return `First shortfall: ${gap(base)} → ${gap(other)}. Lifetime shortfall: ${change(base.totalShortfallReal, other.totalShortfallReal)}. Withdrawable accounts at end: ${change(base.endAccessibleReal, other.endAccessibleReal)}. Ending net worth: ${change(base.endNetWorthReal, other.endNetWorthReal)}.`;
}
