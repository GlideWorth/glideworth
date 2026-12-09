import { describe, expect, it } from "vitest";
import type { MarketPeriod } from "../src/engine/types.js";
import {
  adjustedYear,
  buildSimulationInput,
  createRng,
  datasetLength,
  datasetMeans,
  defaultsForCountry,
  deriveSeed,
  getMarketDataset,
  getTrialMarketPath,
  historicalYearIndexes,
  migrateDocument,
  MonteCarloSettings,
  planDefaultsForHousehold,
  runMonteCarlo,
  sampleMarketPath,
  samplingWeights,
  simulate,
} from "../src/index.js";
import { createSampleDocument, createUkSampleDocument } from "../src/samples/index.js";
import { BEFORE_ADJUSTED_HISTORY } from "./fixtures/monte-carlo-before-adjusted-history.js";

const real = (nominal: number, inflation: number) => (1 + nominal) / (1 + inflation) - 1;
/** ln(1 + real return): its average is the compound (annualised) real return, in log form. */
const logReal = (nominal: number, inflation: number) => Math.log1p(real(nominal, inflation));
const ALL = { stocks: true, bonds: true, inflation: true, dividends: true, crypto: true };

/** FNV-1a 64-bit of a string, as the engine regression tests hash results. */
function fnv(s: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

/** Plan rates as the engine's market periods carry them (nominal). */
const PLAN: MarketPeriod = {
  stocks: 0.035,
  dividendYield: 0.015,
  bonds: 0.01,
  bondYield: 0.03,
  cash: 0.02,
  inflation: 0.025,
  crypto: 0,
};

describe("adjustedYear: history shifted to the plan's returns", () => {
  const ds = getMarketDataset("us-1928");
  const n = datasetLength(ds);
  const years = Array.from({ length: n }, (_, k) => adjustedYear(ds, k, PLAN, PLAN, ALL));
  const mean = (f: (y: (typeof years)[number]) => number) =>
    years.reduce((s, y) => s + f(y), 0) / n;

  it("over every year of the dataset, each series compounds at the plan's real rate", () => {
    expect(mean((y) => y.inflation)).toBeCloseTo(PLAN.inflation, 12);
    expect(mean((y) => logReal(y.stocks + y.dividendYield, y.inflation))).toBeCloseTo(
      logReal(PLAN.stocks + PLAN.dividendYield, PLAN.inflation),
      12,
    );
    expect(mean((y) => y.dividendYield)).toBeCloseTo(PLAN.dividendYield, 12);
    expect(mean((y) => logReal(y.bonds + y.bondYield, y.inflation))).toBeCloseTo(
      logReal(PLAN.bonds + PLAN.bondYield, PLAN.inflation),
      12,
    );
    expect(mean((y) => y.bondYield)).toBeCloseTo(PLAN.bondYield, 12);
    expect(mean((y) => logReal(y.cash, y.inflation))).toBeCloseTo(
      logReal(PLAN.cash, PLAN.inflation),
      12,
    );
  });

  it("keeps the pattern: every year's real growth is scaled by the same factor", () => {
    const m = datasetMeans(ds);
    const factor = Math.exp(
      logReal(PLAN.stocks + PLAN.dividendYield, PLAN.inflation) - m.equityLogReal,
    );
    const s = ds.series;
    for (let k = 0; k < n; k++) {
      const y = years[k]!;
      expect(1 + real(y.stocks + y.dividendYield, y.inflation)).toBeCloseTo(
        (1 + real(s.stocks[k]! + s.dividendYield[k]!, s.inflation[k]!)) * factor,
        12,
      );
    }
    // The worst year for shares is still the worst year (1931), only less extreme than recorded.
    const worst = (f: (k: number) => number) =>
      Array.from({ length: n }, (_, k) => k).sort((a, b) => f(a) - f(b))[0]!;
    expect(worst((k) => years[k]!.stocks + years[k]!.dividendYield)).toBe(
      worst((k) => s.stocks[k]! + s.dividendYield[k]!),
    );
    // US shares beat a 5% real assumption: the factor scales growth down.
    expect(factor).toBeLessThan(0.99);
  });

  it("leaves series that do not vary at the plan's rate", () => {
    const base = { ...PLAN, stocks: 0.04 };
    const y = adjustedYear(ds, 3, PLAN, base, { ...ALL, stocks: false, inflation: false });
    expect(y.stocks).toBe(0.04);
    expect(y.inflation).toBe(PLAN.inflation);
  });
});

describe("samplingWeights: how often each method uses each data year", () => {
  const ds = getMarketDataset("us-1928");
  const n = datasetLength(ds);
  it.each([
    ["historical-random-restart", 45],
    ["block-bootstrap", 32],
    ["historical-sequential", 30],
  ] as const)("matches the years %s actually draws (%i-year plan)", (method, periods) => {
    const settings = MonteCarloSettings.parse({ method, blockLength: 5 });
    const w = samplingWeights(settings, n, periods);
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    const trials = method === "historical-sequential" ? n - periods + 1 : 20_000;
    const counts = new Float64Array(n);
    for (let t = 0; t < trials; t++)
      for (const k of historicalYearIndexes(settings, ds, periods, createRng(deriveSeed(7, t)), t))
        counts[k]! += 1 / (trials * periods);
    for (let k = 0; k < n; k++)
      expect(Math.abs(counts[k]! - w[k]!)).toBeLessThan(
        method === "historical-sequential" ? 1e-12 : 0.0015,
      );
  });

  it("random start years favour later years; plain averages would miss the plan", () => {
    const w = samplingWeights({ method: "historical-random-restart", blockLength: 5 }, n, 45);
    expect(w[n - 1]!).toBeGreaterThan(w[0]! * 2);
  });
});

// These run the real Monte Carlo runner (hundreds of trials), so they get a longer limit than the 5 s default.
describe("a household outside the US", { timeout: 60_000 }, () => {
  it("gets adjusted history by default in new plans, and a US household does not", () => {
    const people = [{ role: "primary", birthMonth: "1980-01" as const }];
    for (const country of ["GB", "DE", "CA", "AU", "XX"])
      expect(
        planDefaultsForHousehold({ location: { country }, people }).monteCarlo?.historicalReturns,
      ).toBe("plan-assumptions");
    expect(defaultsForCountry("GB").monteCarlo.historicalReturns).toBe("plan-assumptions");
    expect(
      planDefaultsForHousehold({ location: { country: "US", region: "CA" }, people }).monteCarlo,
    ).toEqual({ dataset: "us-1928" });
    expect(defaultsForCountry("US").monteCarlo.historicalReturns).toBe("as-recorded");
  });

  it("simulates a mean (compound) real return that matches the plan's own assumptions", () => {
    const doc = createUkSampleDocument();
    const plan = doc.plans[0]!;
    expect(plan.monteCarlo.historicalReturns).toBe("plan-assumptions");
    const input = buildSimulationInput(doc, plan.id);
    const base = simulate(input).periods.map((p) => {
      const { sourceYear: _s, ...m } = p.market;
      return m;
    });
    const a = plan.assumptions;
    const rate = (s: typeof a.inflation) => (s.kind === "fixed" ? s.rate : Number.NaN);
    const inflation = rate(a.inflation);
    // The plan's rates compound in the projection: compare compound (log) averages.
    const target = {
      equity: logReal(rate(a.stockReturn) + rate(a.dividendYield), inflation),
      bonds: logReal(rate(a.bondReturn) + rate(a.bondYield), inflation),
      cash: logReal(rate(a.cashReturn), inflation),
    };
    const settings = MonteCarloSettings.parse({ ...plan.monteCarlo, trials: 400, seed: 42 });
    const asRecorded = { ...settings, historicalReturns: "as-recorded" as const };
    const sums = { equity: 0, bonds: 0, cash: 0, inflation: 0, recordedEquity: 0, n: 0 };
    for (let t = 0; t < settings.trials; t++) {
      // The runner's own path for the trial (prepareRun + sampler), as a Monte Carlo run uses it.
      const path = getTrialMarketPath(input, settings, t);
      const recorded = sampleMarketPath(asRecorded, base.length, createRng(deriveSeed(42, t)), t, {
        base,
      });
      path.periods.forEach((p, i) => {
        const r = recorded.periods[i]!;
        expect(p.sourceYear).toBe(r.sourceYear); // the same years, only shifted
        sums.equity += logReal(p.stocks + p.dividendYield, p.inflation);
        sums.bonds += logReal(p.bonds + p.bondYield, p.inflation);
        sums.cash += logReal(p.cash, p.inflation);
        sums.inflation += p.inflation;
        sums.recordedEquity += logReal(r.stocks + r.dividendYield, r.inflation);
        sums.n++;
      });
    }
    // Sampling noise over 400 trials of 45 years is about a tenth of a point.
    expect(Math.abs(sums.equity / sums.n - target.equity)).toBeLessThan(0.003);
    expect(Math.abs(sums.bonds / sums.n - target.bonds)).toBeLessThan(0.003);
    expect(Math.abs(sums.cash / sums.n - target.cash)).toBeLessThan(0.003);
    expect(Math.abs(sums.inflation / sums.n - inflation)).toBeLessThan(0.003);
    // As recorded, US shares returned far more than this plan assumes.
    expect(sums.recordedEquity / sums.n - target.equity).toBeGreaterThan(0.015);
  });

  it("is labelled in the result, and scores lower than US history as recorded", () => {
    const doc = createUkSampleDocument();
    const plan = doc.plans[0]!;
    const input = buildSimulationInput(doc, plan.id);
    // Spending raised until outcomes vary (as in docs/design/uk-dataset-replacement.md).
    for (const e of input.plan.expenses)
      if (e.amount.value > 1_000) e.amount = { ...e.amount, value: e.amount.value * 1.6 };
    const settings = { ...plan.monteCarlo, trials: 300, seed: 42 };
    const adjusted = runMonteCarlo(input, settings);
    const recorded = runMonteCarlo(input, { ...settings, historicalReturns: "as-recorded" });
    expect(adjusted.returnsAdjustment).toEqual({
      kind: "plan-assumptions",
      label:
        "Uses the ups and downs of US market history 1928-2025, adjusted so average returns match this plan's assumptions.",
      short: "US history adjusted to this plan's returns",
    });
    expect(recorded.returnsAdjustment).toBeUndefined();
    expect(adjusted.successRate).toBeLessThan(recorded.successRate);
  });

  it("ignores the setting for random (normal) returns", () => {
    const doc = createUkSampleDocument();
    const plan = doc.plans[0]!;
    const input = buildSimulationInput(doc, plan.id);
    const settings = { ...plan.monteCarlo, method: "normal" as const, trials: 50, seed: 1 };
    const a = runMonteCarlo(input, settings);
    const b = runMonteCarlo(input, { ...settings, historicalReturns: "as-recorded" });
    expect(a.returnsAdjustment).toBeUndefined();
    expect(a.successRate).toBe(b.successRate);
  });
});

/**
 * A fingerprint of a whole Monte Carlo result that is the same on every platform. Hashing the raw JSON is
 * not: Math.exp, Math.log and Math.pow can differ in the last bit between macOS, Linux on ARM and Linux on
 * x86, so the same engine gives a few numbers that differ by about 1e-16 of their size. For each top-level
 * field this keeps the count, the plain and position-weighted sums of its numbers (with their absolute
 * sums, for the tolerance), and an exact hash of everything that is not a number (keys, strings, flags).
 */
type Fingerprint = Record<
  string,
  { n: number; sum: number; abs: number; weighted: number; weightedAbs: number; text: string }
>;
function fingerprint(result: object): Fingerprint {
  const out: Fingerprint = {};
  for (const [key, value] of Object.entries(result)) {
    if (key === "durationMs") continue;
    let n = 0;
    let sum = 0;
    let abs = 0;
    let weighted = 0;
    let weightedAbs = 0;
    const text: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === "number") {
        n++;
        sum += v;
        abs += Math.abs(v);
        weighted += n * v;
        weightedAbs += n * Math.abs(v);
      } else if (Array.isArray(v)) {
        text.push("[");
        v.forEach(walk);
        text.push("]");
      } else if (v !== null && typeof v === "object") {
        for (const [k, x] of Object.entries(v)) {
          text.push(k);
          walk(x);
        }
      } else text.push(String(v));
    };
    walk(value);
    out[key] = { n, sum, abs, weighted, weightedAbs, text: fnv(text.join("|")) };
  }
  return out;
}

/** Fields of `actual` that differ from `expected` by more than rounding noise (1e-9 of their size). */
function moved(actual: Fingerprint, expected: Fingerprint): string[] {
  const keys = new Set([...Object.keys(actual), ...Object.keys(expected)]);
  return [...keys].filter((k) => {
    const a = actual[k];
    const e = expected[k];
    if (!a || !e) return true;
    return (
      a.n !== e.n ||
      a.text !== e.text ||
      Math.abs(a.sum - e.sum) > 1e-9 * e.abs ||
      Math.abs(a.weighted - e.weighted) > 1e-9 * e.weightedAbs
    );
  });
}

const METHODS = ["historical-random-restart", "block-bootstrap", "historical-sequential"] as const;

describe("results that must not move", { timeout: 60_000 }, () => {
  it.each(METHODS)("a US plan's results are unchanged (%s)", (method) => {
    const doc = createSampleDocument();
    const plan = doc.plans[0]!;
    expect(plan.monteCarlo.historicalReturns).toBeUndefined();
    const input = buildSimulationInput(doc, plan.id);
    const settings = { ...plan.monteCarlo, method, trials: 200, seed: 42 };
    const r = runMonteCarlo(input, settings);
    expect(moved(fingerprint(r), BEFORE_ADJUSTED_HISTORY.us[method])).toEqual([]);
    // Leaving the field out is exactly "as recorded" (same machine, so compared exactly).
    const explicit = runMonteCarlo(input, { ...settings, historicalReturns: "as-recorded" });
    const { durationMs: _a, ...absent } = r;
    const { durationMs: _b, ...asRecorded } = explicit;
    expect(asRecorded).toEqual(absent);
    // The check would catch a real change: the same plan adjusted to its returns does not match.
    const adjusted = runMonteCarlo(input, { ...settings, historicalReturns: "plan-assumptions" });
    expect(moved(fingerprint(adjusted), BEFORE_ADJUSTED_HISTORY.us[method])).toContain(
      "successRate",
    );
  });

  it.each(METHODS)(
    "an existing non-US plan (saved without the field) is unchanged (%s)",
    (method) => {
      // A UK plan saved at schema version 7: its Monte Carlo settings have no historicalReturns.
      const saved = createUkSampleDocument() as unknown as {
        schemaVersion: number;
        plans: { monteCarlo: Record<string, unknown> }[];
      };
      saved.schemaVersion = 7;
      for (const p of saved.plans) delete p.monteCarlo.historicalReturns;
      const doc = migrateDocument(saved);
      const plan = doc.plans[0]!;
      expect(plan.monteCarlo.historicalReturns).toBeUndefined();
      const input = buildSimulationInput(doc, plan.id);
      const r = runMonteCarlo(input, { ...plan.monteCarlo, method, trials: 200, seed: 42 });
      expect(r.returnsAdjustment).toBeUndefined();
      expect(moved(fingerprint(r), BEFORE_ADJUSTED_HISTORY.uk[method])).toEqual([]);
    },
  );
});
