import {
  createMonteCarloSession,
  createRng,
  DEFAULT_SOLVER_SEED,
  deriveSeed,
  ExpenseEvent,
  firstFullRetirementIndex,
  goalSeek,
  type MarketPath,
  type MonteCarloSettings,
  type PeriodResult,
  type Plan,
  type ProjectionResult,
  runMonteCarlo,
  sampleMarketPath,
  simulate,
  type SimulationInput,
  toBasis,
} from "@glideworth/core";
import { deepEqual } from "../../plan-editor/state/merge";
import { type Decision, decisionOptions, type Option, optionalShare, optionInput } from "./options";

const SCENARIOS = 100;
const MAX_EVALUATIONS = 11;
export type Progress = (phase: "markets" | "spending", fraction: number) => void;

export interface Row extends Option {
  funded: number;
  medianEnd: number;
  essentialsShort: number;
  essentialsShortInWeakMarkets: number;
}

export interface Cuts {
  affected: number;
  medianMonthly: number;
  medianMonths: number;
  longestMonths: number;
}

export interface Comparison {
  rows: Row[];
  scenarios: number;
  seed: number;
  weak: number;
  weakYears: number;
  endMonth: string;
  flexStart: string | null;
  cuts: Cuts | null;
  notes: string[];
}

export type Spending =
  | { planned: number; later: number; target: number; uncertainty: number }
  | { reason: string };

export class DecisionUnavailable extends Error {}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length ? (values[mid]! + values[Math.floor((values.length - 1) / 2)]!) / 2 : 0;
}

/** A rule reduces the request before funding is allocated. For a hybrid expense keep its
 * original essential portion intact, even after a cut to the discretionary part. */
export function spendingOutcome(periods: PeriodResult[], plan: Plan) {
  let cut = 0;
  let months = 0;
  let consecutive = 0;
  let longest = 0;
  let essentialsShort = false;
  for (const p of periods) {
    let reduction = 0;
    for (const line of p.expenses) {
      // Only the comparison's step rule is active, so flexCut is strictly below one.
      const before = line.requested / (1 - (line.flexCut ?? 0));
      reduction += before - line.requested;
      const essential =
        line.spendingType === "not-spending" ? 0 : before * (1 - optionalShare(plan, line));
      if (essential - line.funded > 0.005) essentialsShort = true;
    }
    if (reduction > 0.005) {
      cut += toBasis(reduction, p, "real", "flow");
      months += p.months;
      consecutive += p.months;
      longest = Math.max(longest, consecutive);
    } else consecutive = 0;
  }
  return { cut, months, longest, essentialsShort };
}

function workPay(result: ProjectionResult, ids: string[]) {
  return result.periods.reduce(
    (sum, p) =>
      sum +
      toBasis(
        p.income.reduce((pay, l) => (ids.includes(l.sourceId) ? pay + l.amount : pay), 0),
        p,
        "real",
        "flow",
      ),
    0,
  );
}

function comparableOptions(input: SimulationInput, result: ProjectionResult, decision: Decision) {
  const pay = workPay(result, decision.workIds);
  return decision.options.filter((option) => {
    if (option.choice === "planned" || option.choice === "flex") return true;
    const moved = simulate(optionInput(input, option));
    const delta = workPay(moved, decision.workIds) - pay;
    if (option.choice === "later" ? delta <= 0.005 : delta >= -0.005) {
      decision.notes.push(
        `A year ${option.choice} didn’t change earnings as expected. Check when your pay starts and ends.`,
      );
      return false;
    }
    if (
      moved.meta.endMonth !== result.meta.endMonth ||
      moved.summary.retirementMonth !== option.month ||
      !deepEqual(
        moved.periods.map((p) => p.market),
        result.periods.map((p) => p.market),
      )
    )
      throw new DecisionUnavailable(
        "Moving retirement also changes the plan’s end date or market assumptions. These options can’t be compared on the same terms.",
      );
    return true;
  });
}

/** Rank the same scenarios once, using real stock returns from the first full year of the
 * original retirement. Avoid selecting a different set of bad markets for each option. */
function weakMarkets(paths: MarketPath[], start: number, years: number) {
  const returns = paths.map((path) =>
    path.periods
      .slice(start, start + years)
      .reduce((factor, m) => (factor * (1 + m.stocks + m.dividendYield)) / (1 + m.inflation), 1),
  );
  const sorted = [...returns].sort((a, b) => a - b);
  const cutoff = sorted[Math.ceil(paths.length / 5) - 1]!;
  // Include ties, but don't manufacture a worst group when all the paths are the same.
  return returns.map((r) => r <= cutoff && cutoff < sorted.at(-1)!);
}

function runOptions(
  input: SimulationInput,
  result: ProjectionResult,
  decision: Decision,
  settings: MonteCarloSettings,
  progress: Progress,
): Comparison {
  const options = comparableOptions(input, result, decision);
  if (options.length < 2) throw new DecisionUnavailable(decision.notes.join(" "));
  const { prepared } = createMonteCarloSession(input, settings);
  const scenarios = prepared.totalTrials;
  // Reuse core's account overrides and sampler context, including FX and adjusted history.
  // Like core's trial runner, derive each path independently from the seed and trial index.
  const paths = Array.from({ length: scenarios }, (_, i) =>
    sampleMarketPath(
      settings,
      prepared.periods,
      createRng(deriveSeed(prepared.seed, i)),
      i,
      prepared.sampler,
    ),
  );
  const start = firstFullRetirementIndex(result)!;
  const weakYears = Math.min(5, result.periods.slice(start).filter((p) => p.months === 12).length);
  const weak = weakMarkets(paths, start, weakYears);
  let cuts: Cuts | null = null;
  const rows = options.map((option, j): Row => {
    const candidate = optionInput(prepared.input, option);
    const outcomes = paths.map((market, i) => {
      const run = simulate(
        { ...candidate, options: { ...candidate.options, market, lean: false } },
        prepared.deps,
      );
      const last = run.periods.at(-1)!;
      progress("markets", (j + (i + 1) / scenarios) / options.length);
      return {
        funded: run.summary.success,
        end: toBasis(last.totals.liquidNetWorth, last, "real", "stock"),
        ...spendingOutcome(run.periods, candidate.plan),
      };
    });
    if (option.choice === "flex") {
      const affected = outcomes.filter((o) => o.months > 0);
      cuts = {
        affected: affected.length,
        medianMonthly: median(affected.map((o) => o.cut / o.months)),
        medianMonths: median(affected.map((o) => o.months)),
        longestMonths: Math.max(0, ...affected.map((o) => o.longest)),
      };
    }
    return {
      ...option,
      funded: outcomes.filter((o) => o.funded).length,
      medianEnd: median(outcomes.map((o) => o.end)),
      essentialsShort: outcomes.filter((o) => o.essentialsShort).length,
      essentialsShortInWeakMarkets: outcomes.filter((o, i) => weak[i] && o.essentialsShort).length,
    };
  });
  return {
    rows,
    scenarios,
    seed: prepared.seed,
    weak: weak.filter(Boolean).length,
    weakYears,
    cuts,
    endMonth: result.meta.endMonth,
    notes: decision.notes,
    flexStart: decision.flexStart,
  };
}

/** Solve a new, flat, inflation-linked expense only from retirement. Applying a spending
 * multiplier to the plan would change spending at work, one-offs and mixed currencies. */
async function solveExtra(
  input: SimulationInput,
  milestoneId: string,
  settings: MonteCarloSettings,
  target: number,
  max: number,
  progress: (fraction: number) => void,
) {
  let id = "decision-extra";
  while (input.plan.expenses.some((e) => e.id === id)) id += "x";
  const extra = ExpenseEvent.parse({
    id,
    name: "Extra retirement spending",
    owner: "joint",
    type: "living",
    amount: { value: 0, basis: "real" },
    frequency: "monthly",
    spendingType: "discretionary",
    range: { start: { kind: "milestone", milestoneId }, end: { kind: "planEnd" } },
  });
  const plan = { ...input.plan, expenses: [...input.plan.expenses, extra] };
  const answer = await goalSeek(
    { ...input, plan },
    {
      variable: { kind: "path", path: `/expenses/[id=${id}]/amount/value` },
      direction: "maximize",
      bounds: { min: 0, max },
      objective: { kind: "successRate", target },
      tolerance: Math.max(1, max / 512),
      maxEvaluations: MAX_EVALUATIONS,
      monteCarlo: settings,
      sensitivityDeltas: [],
    },
    {
      // With few scenarios the score is a staircase. Interpolation can spend nearly
      // the entire budget on a flat step, especially at 100% observed funding.
      bisectionOnly: true,
      evaluate: async (candidate) =>
        runMonteCarlo(candidate, settings, { metrics: [], keepTrials: false }),
      onProgress: (n) => progress(n / MAX_EVALUATIONS),
    },
  );
  return answer.bracket;
}

async function additionalSpending(
  input: SimulationInput,
  baseline: ProjectionResult,
  comparison: Comparison,
  decision: Decision,
  settings: MonteCarloSettings,
  progress: Progress,
): Promise<Spending> {
  const planned = comparison.rows.find((r) => r.choice === "planned")!;
  const later = comparison.rows.find((r) => r.choice === "later");
  if (!later) return { reason: "There’s no later retirement date to test." };
  if (!planned.funded)
    return {
      reason:
        "The current plan ran short in every scenario, so there’s no funded spending level to match.",
    };
  if (later.funded < planned.funded)
    return {
      reason:
        "Working longer covered fewer scenarios at your current spending, even before adding anything.",
    };
  const target = planned.funded / comparison.scenarios;
  const first = baseline.periods[firstFullRetirementIndex(baseline)!]!;
  const max = Math.max(
    1,
    (2 * toBasis(first.totals.expenses, first, "real", "flow")) / first.months,
    (2 * toBasis(first.totals.liquidNetWorth, first, "real", "stock")) /
      baseline.periods.slice(first.index).reduce((sum, p) => sum + p.months, 0),
  );
  const base = await solveExtra(input, decision.milestoneId, settings, target, max, (p) =>
    progress("spending", p / 2),
  );
  const after = await solveExtra(
    optionInput(input, later),
    decision.milestoneId,
    settings,
    target,
    max,
    (p) => progress("spending", 0.5 + p / 2),
  );
  if (
    base?.feasible == null ||
    after?.feasible == null ||
    base.infeasible == null ||
    after.infeasible == null
  )
    return {
      reason:
        "The search couldn’t find both spending limits. The comparison below still uses your planned spending.",
    };
  return {
    planned: base.feasible,
    later: after.feasible,
    target,
    uncertainty: Math.max(base.infeasible - base.feasible, after.infeasible - after.feasible),
  };
}

export async function compareRetirement(
  input: SimulationInput,
  progress: Progress,
  onOptions: (comparison: Comparison) => void,
) {
  const baseline = simulate(input);
  const decision = decisionOptions(input, baseline);
  if (typeof decision === "string") throw new DecisionUnavailable(decision);
  const settings: MonteCarloSettings = {
    ...input.plan.monteCarlo,
    trials: SCENARIOS,
    seed: input.plan.monteCarlo.seed ?? DEFAULT_SOLVER_SEED,
    success: { kind: "all-funded" },
  };
  const comparison = runOptions(input, baseline, decision, settings, progress);
  onOptions(comparison);
  return additionalSpending(input, baseline, comparison, decision, settings, progress);
}
