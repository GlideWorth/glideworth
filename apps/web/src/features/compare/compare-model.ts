/** Compare: which plans to open, metrics per plan, and an attribution of the end-net-worth difference. */

import {
  financialIndependence,
  type Plan,
  type ProjectionResult,
  retirementWithdrawalRate,
  savingsRateWhileWorking,
  spendingIn,
} from "@glideworth/core";
import { conv, total } from "../../lib/money";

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
  const fromPreset = preset.filter((id) => known.has(id));
  if (fromPreset.length >= 2) return fromPreset.slice(0, 4);
  const active = activeId && known.has(activeId) ? activeId : candidates[0]?.id;
  if (!active) return [];
  const parent = candidates.find((c) => c.id === active)?.parentPlanId;
  if (parent && known.has(parent) && parent !== active) return [parent, active];
  const second = candidates.find((c) => c.id !== active)?.id;
  return second ? [active, second] : [active];
}

export interface CompareMetrics {
  endNetWorthReal: number;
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
  return {
    endNetWorthReal: r.summary.endNetWorthReal,
    peakNetWorthReal: Math.max(...r.periods.map((p) => total(p, "netWorth", "real"))),
    retirementYear: r.summary.retirementYear,
    fiYear: financialIndependence(r, { milestones: plan?.milestones, people }).year,
    firstShortfallYear: r.summary.firstShortfallYear,
    totalShortfallReal: r.periods.reduce((s, p) => s + total(p, "shortfall", "real"), 0),
    lifetimeTaxesReal: r.summary.lifetimeTaxesReal,
    lifetimeSpendingReal: r.periods.reduce((s, p) => s + spendingIn(p, "real"), 0),
    workingSavingsRate: savingsRateWhileWorking(r),
    firstWithdrawalRate: retirementWithdrawalRate(r)?.rate ?? null,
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
