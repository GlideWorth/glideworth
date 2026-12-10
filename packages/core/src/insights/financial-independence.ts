/**
 * Financial independence: the date from which work is optional. One definition here, read by the
 * dashboard, the report, Compare, check-ins, shared summaries and the API and MCP plan summary, so no
 * page can say "never" while another says the plan is fully funded.
 *
 * The plan is financially independent from the EARLIER of:
 *   - `target`: the plan's own financial-independence milestone (for example "liquid net worth at
 *     least 25× spending") is reached; and
 *   - `work-stops`: earned income (wages and self-employment, `totals.earnedIncome`) stops for good and, from then to the
 *     end of the plan, no year runs short. The projection itself shows that the money, pensions and
 *     other income cover spending without more work, so work is optional from that date.
 *
 * The rule-of-thumb target alone said "never" for plans that pensions and benefits carry: a pot that
 * never reaches 25× spending can still last, because it only has to cover what income does not.
 *
 * It is not reached only when earned income runs to the end of the plan, or when money runs short
 * after work stops; the result says which, in words.
 */
import type { Milestone } from "../schema/milestones.js";
import type { MonthDate } from "../schema/primitives.js";
import { retirementResolution } from "../engine/milestone-facts.js";
import type { ProjectionResult } from "../engine/types.js";

/** What the date means, for a label under the figure. */
export const FINANCIAL_INDEPENDENCE_MEANING = "When work becomes optional";

export interface FinancialIndependence {
  status: "reached" | "not-reached";
  /** First month of financial independence; null when not reached. */
  month: MonthDate | null;
  year: number | null;
  /**
   * Which test gave the date: `target` (the plan's FI milestone) or `work-stops` (earned income
   * ends and the plan stays funded without it). Null when not reached.
   */
  via: "target" | "work-stops" | null;
  /**
   * The projection knows the year, not the month (a milestone checked on year-end figures, or work
   * that stops at a year's end with no retirement month): write the year alone.
   */
  byYear: boolean;
  /** Already financially independent at the start of the plan. */
  atStart: boolean;
  /** Not reached: why, as a short phrase ("Money runs short in 2061"). Null when reached. */
  notReachedReason: string | null;
  /** One plain sentence on what the date rests on. */
  explanation: string;
}

type PlanFacts = {
  milestones?: readonly Milestone[] | undefined;
  people?: readonly { id: string; role?: string }[] | undefined;
};

/** Older documents and imports name the FI milestone instead of setting its kind. */
const FI_NAME = /(^|[-_])fi($|[-_])|financial independence|\bFIRE?\b/i;

const EARNED = new Set(["wage", "self-employment"]);

const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monthOf = (i: number): MonthDate =>
  `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}` as MonthDate;

/** The FI target milestone as resolved in the projection, found by kind (else by its id or name). */
function targetResolution(result: Pick<ProjectionResult, "milestones">, plan: PlanFacts) {
  const defs = plan.milestones;
  if (defs) {
    const def = defs.find((m) => m.kind === "financial-independence" && m.enabled !== false);
    if (def) return result.milestones.find((m) => m.milestoneId === def.id);
  }
  return result.milestones.find((m) => FI_NAME.test(`${m.milestoneId} ${m.name}`));
}

/** The plan's financial-independence date (see the file header). */
export function financialIndependence(
  result: Pick<ProjectionResult, "periods" | "milestones">,
  plan: PlanFacts = {},
): FinancialIndependence {
  const periods = result.periods;
  const first = periods[0];
  const last = periods.at(-1);
  const target = targetResolution(result, plan);
  // A target met while money later runs short is not independence (a plan that is out of money
  // spends nothing, and any pot is 25× nothing).
  const shortFrom = (month: string) =>
    periods.find(
      (p) => p.status === "shortfall" && monthIndex(p.startMonth) + p.months > monthIndex(month),
    );
  const targetMonth =
    target?.status === "reached" && target.month && !shortFrom(target.month) ? target.month : null;

  // Work stops after the last period with earned income; -1 when there is none in the plan.
  let lastEarned = -1;
  periods.forEach((p, i) => {
    const earned =
      p.totals.earnedIncome ??
      p.income.reduce((s, l) => s + (EARNED.has(l.taxCharacter) ? l.amount : 0), 0);
    if (earned > 0) lastEarned = i;
  });
  const worksToEnd = periods.length > 0 && lastEarned === periods.length - 1;
  const shortAfter = periods.find((p, i) => i >= lastEarned && p.status === "shortfall");

  let stopMonth: MonthDate | null = null;
  let stopByYear = false;
  if (first && !worksToEnd && !shortAfter) {
    if (lastEarned < 0) stopMonth = first.startMonth;
    else {
      const p = periods[lastEarned]!;
      const start = monthIndex(p.startMonth);
      const after = start + p.months; // first month of the next period
      // The retirement milestone gives the month when it falls in that last working period.
      const ret =
        plan.milestones && plan.people
          ? retirementResolution(plan.milestones, plan.people, result)
          : null;
      const r = ret?.status === "reached" && ret.month ? monthIndex(ret.month) : null;
      if (r !== null && r > start && r <= after) stopMonth = monthOf(r);
      else {
        stopMonth = monthOf(after);
        stopByYear = true;
      }
    }
  }

  const targetByYear = target?.via !== "time";
  const useTarget =
    targetMonth !== null &&
    (stopMonth === null || monthIndex(targetMonth) <= monthIndex(stopMonth));
  const month = useTarget ? targetMonth : stopMonth;

  if (month !== null) {
    const atStart = !!first && monthIndex(month) <= monthIndex(first.startMonth) + first.months - 1;
    return {
      status: "reached",
      month,
      year: Number(month.slice(0, 4)),
      via: useTarget ? "target" : "work-stops",
      byYear: useTarget ? targetByYear : stopByYear,
      atStart,
      notReachedReason: null,
      explanation: useTarget
        ? `Your savings reach the plan's financial-independence target (${target!.name}).`
        : lastEarned < 0
          ? "With no earned income in the plan, your savings and other income cover spending to the end."
          : "From when work stops, your savings and other income cover spending to the end of the plan.",
    };
  }

  const firstShort = periods.find((p) => p.status === "shortfall");
  const reason = shortAfter
    ? `Money runs short in ${firstShort!.year}`
    : worksToEnd
      ? `Work continues to ${last!.year}`
      : "No years in the plan";
  return {
    status: "not-reached",
    month: null,
    year: null,
    via: null,
    byYear: false,
    atStart: false,
    notReachedReason: reason,
    explanation: shortAfter
      ? `Spending is not fully covered from ${firstShort!.year}, so work does not become optional before the plan ends.`
      : worksToEnd
        ? "Earned income continues to the end of the plan, so it never shows spending covered without work."
        : "The plan has no years to project.",
  };
}
