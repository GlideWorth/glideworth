import {
  applyPlanPatch,
  type ExpenseLine,
  firstFullRetirementIndex,
  FlexSpending,
  formatMonth,
  milestoneAtMonthPatch,
  parseMonth,
  type PatchOp,
  type Plan,
  type ProjectionResult,
  retirementMilestone,
  type SimulationInput,
} from "@glideworth/core";

export type Choice = "earlier" | "planned" | "later" | "flex";

export interface Option {
  choice: Choice;
  month: string;
  patch: PatchOp[];
}

export interface Decision {
  milestoneId: string;
  workIds: string[];
  options: Option[];
  notes: string[];
  flexStart: string | null;
}

export const flexRule = FlexSpending.parse({}).rules[0]!;

/** The same discretionary share the engine uses for mixed expenses. */
export function optionalShare(plan: Plan, line: ExpenseLine): number {
  if (line.spendingType === "hybrid")
    return plan.expenses.find((e) => e.id === line.sourceId)?.discretionaryShare ?? 0.5;
  return line.spendingType === "discretionary" ? 1 : 0;
}

/** A move must change pay, and must preserve how the user defined retirement. In particular,
 * never let milestoneAtMonthPatch turn a savings target into a fixed date. */
export function decisionOptions(
  input: SimulationInput,
  result: ProjectionResult,
): Decision | string {
  const { plan, household } = input;
  const milestone = retirementMilestone(plan.milestones, household.people);
  if (!milestone?.enabled) return "Set a retirement date for the main person in your plan first.";
  const criterion = milestone.criteria[0];
  if (
    milestone.criteria.length !== 1 ||
    !criterion ||
    (criterion.kind !== "age" && criterion.kind !== "date") ||
    criterion.when !== "at" ||
    milestone.effects.length ||
    plan.milestones.some((m) => m.enabled && m.kind === "retirement" && m !== milestone)
  )
    return "This comparison needs a single retirement age or date for the household. It can’t move separate retirements or conditional milestones.";
  const month = result.summary.retirementMonth;
  if (!month || month <= result.meta.startMonth || month > result.meta.endMonth)
    return "Choose a retirement date after the plan starts and before it ends to compare working another year.";
  if (plan.withdrawalStrategy?.enabled || plan.riskGuardrails?.enabled || plan.flexSpending.enabled)
    return "This plan already adjusts spending. Compare a plan with fixed expense rules to avoid counting cuts twice.";
  const work = plan.income.filter(
    (i) =>
      i.enabled &&
      ["salary", "hourly", "self-employment"].includes(i.type) &&
      i.frequency !== "once" &&
      i.range.end.kind === "milestone" &&
      i.range.end.milestoneId === milestone.id &&
      i.range.end.offsetMonths === 0,
  );
  if (!work.length)
    return "Link the end of your pay to the retirement milestone. Moving a date on its own won’t add a year of pay.";
  const first = firstFullRetirementIndex(result);
  const period = first === null ? null : result.periods[first];
  if (!period || period.months !== 12)
    return "The plan needs at least one full year after retirement to compare spending.";
  const expenses = result.periods
    .slice(period.index)
    .flatMap((p) => p.expenses)
    .filter((line) => line.requested > 0 && line.spendingType !== "not-spending");
  if (!expenses.length)
    return "Add retirement expenses to your plan to compare how long your money lasts.";

  const workIds = work.map((i) => i.id);
  const options: Option[] = [];
  const notes: string[] = [];
  if (!expenses.some((line) => optionalShare(plan, line) < 1))
    notes.push(
      "No retirement costs are marked essential. Check your expense categories before relying on the shortfall counts.",
    );
  const move = (choice: "earlier" | "later", offset: number) => {
    const at = parseMonth(month) + offset;
    const date = formatMonth(at);
    if (date < result.meta.startMonth || date > result.meta.endMonth) {
      notes.push(`A year ${choice} falls outside the plan.`);
      return;
    }
    options.push({ choice, month: date, patch: milestoneAtMonthPatch(input, milestone.id, at) });
  };
  move("earlier", -12);
  options.push({ choice: "planned", month, patch: [] });
  move("later", 12);

  // The engine tests the flex window once per period. Starting in the first full retired
  // period avoids cutting spending in the working months of a mid-year retirement.
  const canCut = expenses.some(
    (line) => line.sourceKind === "expense" && optionalShare(plan, line) > 0,
  );
  if (canCut) {
    const flex = FlexSpending.parse({
      enabled: true,
      window: {
        start: {
          kind: "milestone",
          milestoneId: milestone.id,
          offsetMonths: parseMonth(period.startMonth) - parseMonth(month),
        },
        end: { kind: "planEnd" },
      },
    });
    options.push({
      choice: "flex",
      month,
      patch: [{ op: "replace", path: "/flexSpending", value: flex }],
    });
  } else {
    notes.push(
      "No optional retirement costs to cut. Mark an expense as discretionary or partly discretionary to test flexible spending.",
    );
  }
  return {
    milestoneId: milestone.id,
    workIds,
    options,
    notes,
    flexStart: canCut ? period.startMonth : null,
  };
}

export function optionInput(input: SimulationInput, option: Option): SimulationInput {
  return option.patch.length ? { ...input, plan: applyPlanPatch(input.plan, option.patch) } : input;
}
