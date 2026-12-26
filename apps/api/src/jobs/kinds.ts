/**
 * What each kind of calculation is: how it runs, where its result is cached and what an agent is told of it.
 *
 * One entry per kind, so a result reads the same whether the caller waited for it or polled for it later, and
 * a new kind is added here instead of in the runner, the cache and every MCP tool that returns a job. How a
 * request becomes `params` is `SimulationService`'s (the plan's settings fill the gaps).
 */
import type { SimulationInput } from "@glideworth/core";
import type { CoreDeps } from "../deps.js";
import type { CacheKind } from "../services/cache.js";
import {
  compactAttribution,
  compactMonteCarlo,
  compactOptimise,
  compactRothPlan,
  compactSolver,
  compactStrategies,
  compactStrategyMatrix,
  type Detail,
} from "../views.js";

export interface JobHooks {
  /** 0..1 */
  onProgress: (fraction: number) => void;
  signal: AbortSignal;
}

interface RunContext {
  deps: CoreDeps;
  /** For runners that count trials. */
  trials: { signal: AbortSignal; onProgress: (done: number, total: number) => void };
  /** For runners that count engine evaluations. */
  solver: { signal: AbortSignal; onProgress: (evaluations: number) => void };
}

/** Kinds a caller can start as a job. */
export type SubmittableKind =
  | "monte-carlo"
  | "historical"
  | "goal-seek"
  | "max-spending"
  | "earliest-retirement"
  | "required-savings"
  | "required-portfolio"
  | "safe-withdrawal-rate"
  | "guardrails"
  | "sensitivity"
  | "attribution"
  | "tax-strategy"
  | "strategy-matrix"
  | "roth-conversion-plan"
  | "optimise-plan";
/** Kinds the server runs for itself; never a stored job. */
type InternalKind = "result-change" | "mc-shard" | "projection";
export type JobKind = SubmittableKind | InternalKind;

interface CalculationKind {
  // oxlint-disable-next-line typescript/no-explicit-any -- params are validated by the route/service schema per kind
  run: (input: SimulationInput, params: any, c: RunContext) => unknown;
  /** The result as an agent reads it. Omitted: it is small enough to pass on as it is. */
  // oxlint-disable-next-line typescript/no-explicit-any -- each entry's result is what its own `run` returned
  summary?: (result: any, detail: Detail) => object;
  /** The chat view a finished job fills. */
  widget?: "outcome" | "answer";
}
interface SubmittableCalculation extends CalculationKind {
  /** Which cache holds the result. */
  cache: CacheKind;
}

const withMonteCarlo = (
  input: SimulationInput,
  monteCarlo: SimulationInput["plan"]["monteCarlo"] | undefined,
): SimulationInput => (monteCarlo ? { ...input, plan: { ...input.plan, monteCarlo } } : input);

export const SUBMITTABLE: Record<SubmittableKind, SubmittableCalculation> = {
  "monte-carlo": {
    // The async runner yields between trial chunks, so `signal` cancels it even in-process.
    run: (input, p, c) =>
      c.deps.runMonteCarloAsync(input, p.settings, {
        ...c.trials,
        keepTrials: p.keepTrials ?? false,
      }),
    cache: "monte-carlo",
    summary: (r, detail) => compactMonteCarlo(r, { detail }),
    widget: "outcome",
  },
  historical: {
    run: (input, p, c) =>
      c.deps.runHistorical(input, {
        ...c.trials,
        keepTrials: p.keepTrials ?? false,
        ...(p.startYears ? { startYears: p.startYears } : {}),
      }),
    cache: "historical",
    summary: (r, detail) => compactMonteCarlo(r, { detail }),
  },
  "goal-seek": {
    run: (input, p, c) => c.deps.goalSeek(input, p.request, c.solver),
    cache: "solver",
    summary: compactSolver,
  },
  "max-spending": {
    run: (input, p, c) => c.deps.solveMaxSpending(input, p, c.solver),
    cache: "solver",
    summary: compactSolver,
    widget: "answer",
  },
  "earliest-retirement": {
    run: (input, p, c) => c.deps.solveEarliestRetirement(input, p, c.solver),
    cache: "solver",
    summary: compactSolver,
    widget: "answer",
  },
  "required-savings": {
    run: (input, p, c) => c.deps.solveRequiredSavings(input, p, c.solver),
    cache: "solver",
    summary: compactSolver,
    widget: "answer",
  },
  "required-portfolio": {
    run: (input, p, c) => c.deps.solveRequiredPortfolio(input, p, c.solver),
    cache: "solver",
    summary: compactSolver,
    widget: "answer",
  },
  "safe-withdrawal-rate": {
    run: (input, p, c) => c.deps.solveSafeWithdrawalRate(input, p, c.solver),
    cache: "solver",
    summary: compactSolver,
    widget: "answer",
  },
  guardrails: {
    run: (input, p, c) =>
      c.deps.evaluateGuardrails(withMonteCarlo(input, p.monteCarlo), p.guardrails, c.solver),
    cache: "solver",
  },
  sensitivity: {
    run: (input, p, c) => c.deps.sensitivityAnalysis(input, p, c.solver),
    cache: "solver",
  },
  attribution: {
    run: (input, p, c) =>
      c.deps.attributeDifference(
        input,
        p.otherPlan,
        { metric: p.metric, ...(p.diff ? { diff: p.diff } : {}) },
        c.solver,
      ),
    cache: "solver",
    summary: (r, detail) => ({ attribution: compactAttribution(r, detail) }),
  },
  "tax-strategy": {
    run: (input, p, c) =>
      p.candidates
        ? c.deps.compareStrategies(input, p.candidates, { objective: p.objective }, c.solver)
        : c.deps.optimiseTaxStrategy(input, { objective: p.objective }, c.solver),
    cache: "solver",
    summary: compactStrategies,
  },
  "strategy-matrix": {
    run: (input, p, c) =>
      c.deps.strategyMetricsMatrix(
        p.successRate === false ? input : withMonteCarlo(input, p.monteCarlo),
        p.candidates ?? c.deps.defaultStrategyCandidates(input),
        { successRate: p.successRate !== false },
        c.solver,
      ),
    cache: "solver",
    summary: compactStrategyMatrix,
  },
  "roth-conversion-plan": {
    run: (input, p, c) => c.deps.planRothConversions(input, p.request, c.solver),
    cache: "solver",
    summary: compactRothPlan,
  },
  "optimise-plan": {
    run: (input, p, c) => c.deps.optimisePlan(input, p.request, c.solver),
    cache: "solver",
    summary: compactOptimise,
  },
};

const INTERNAL: Record<InternalKind, CalculationKind> = {
  /** "Why did my number change?" between two check-ins. */
  "result-change": {
    run: (_input, p, c) => c.deps.attributeResultChange(p.before, p.after, p.options, c.solver),
  },
  /** One slice of a sharded Monte Carlo run. */
  "mc-shard": {
    run: (input, p, c) =>
      c.deps.runMonteCarloShard(input, p.settings, {
        ...c.trials,
        trialOffset: p.trialOffset,
        trialCount: p.trialCount,
      }),
  },
  /** Deterministic projection (used to exercise the worker pipeline). */
  projection: { run: (input, _p, c) => c.deps.simulate(input) },
};

export const CALCULATIONS: Record<JobKind, CalculationKind> = { ...SUBMITTABLE, ...INTERNAL };

/** A stored job's kind is a string: a row written by another version may name one this build lacks. */
const find = (kind: string): CalculationKind | undefined =>
  Object.hasOwn(CALCULATIONS, kind) ? CALCULATIONS[kind as JobKind] : undefined;

/** A finished job's result as an agent reads it, whichever tool returns it. */
export const summarise = (kind: string, result: unknown, detail: Detail = "summary"): object =>
  find(kind)?.summary?.(result, detail) ?? (result as object);

export const widgetOf = (kind: string): CalculationKind["widget"] => find(kind)?.widget;
