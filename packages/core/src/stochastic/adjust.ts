/**
 * `MonteCarloSettings.historicalReturns: 'plan-assumptions'`: replay a historical dataset's sequence
 * of good and bad years, shifted so its long-run average returns equal the plan's own assumptions.
 *
 * Why: the bundled history is the US market 1928-2025, one of the strongest markets of the last
 * century. A household elsewhere whose plan assumes, say, 5% a year above inflation for shares would
 * otherwise be scored against US shares' roughly 8.5% (docs/design/uk-dataset-replacement.md: the same
 * UK plan scored 48% on US history and 24% on long UK history). Shifting keeps what history is good
 * for (crashes, recoveries, inflation shocks and how the series moved together) and takes the level
 * from the plan.
 *
 * What is matched is the plan's rate as the projection uses it: a rate money compounds at. So the
 * history's compound (geometric) average real return is moved to the plan's, not its simple average.
 * With shares swinging about 19% a year, a simple-average match would compound about 1.8 points a
 * year below the plan, and a typical simulated path would fall well short of the plan's own projection.
 *
 * How, for each simulated year drawn from data year k (all rates nominal, real = (1 + r) / (1 + i) - 1):
 *  - inflation: i'_k = i_k + (plan inflation - history's average inflation);
 *  - shares: 1 + the year's real total return (price + dividends) is multiplied by
 *    (1 + plan real total) / (history's compound average of 1 + real total); the dividend yield is
 *    scaled by (plan yield / history's average yield), so it stays positive and keeps its pattern;
 *    price = total - dividends;
 *  - bonds: the same with the bond yield;
 *  - cash: 1 + its real return is multiplied the same way.
 * Every factor is the same in every year, so each series' good and bad years keep their order and
 * relative size, and no year can lose more than everything. The averages are weighted by how often
 * the sampling method uses each year (`samplingWeights`), so the compound average real return of the
 * simulated years equals the plan's for every method.
 * Series a plan does not vary (`vary`) stay at the plan's rate, as without the adjustment.
 *
 * Pure: no clock, no randomness (the samplers choose the years).
 */
import type { MarketPeriod } from "../engine/types.js";
import type { MonteCarloSettings } from "../schema/montecarlo.js";
import { getMarketDataset, type MarketDataset } from "./data/index.js";

/**
 * Long-run averages of a dataset, over the years each series has data. Inflation and yields are
 * simple averages; returns are the mean of ln(1 + real return), i.e. the compound average real
 * return is exp(value) - 1.
 */
export interface DatasetMeans {
  inflation: number;
  /** Mean log real total return on shares (price + dividends). */
  equityLogReal: number;
  dividendYield: number;
  /** Mean log real total return on bonds (price + yield). */
  bondLogReal: number;
  bondYield: number;
  /** Mean log real return on cash; null when the dataset has no cash series. */
  cashLogReal: number | null;
}

const logReal = (nominal: number, inflation: number) => Math.log((1 + nominal) / (1 + inflation));

const real = (nominal: number, inflation: number) => (1 + nominal) / (1 + inflation) - 1;
const nominal = (realRate: number, inflation: number) => (1 + realRate) * (1 + inflation) - 1;

const meansCache = new WeakMap<MarketDataset, DatasetMeans>();

/** Plain averages over every year of the dataset (each year weighted equally). */
export function datasetMeans(ds: MarketDataset): DatasetMeans {
  const cached = meansCache.get(ds);
  if (cached) return cached;
  const n = ds.series.inflation.length;
  const out = weightedMeans(ds, new Float64Array(n).fill(1 / n));
  meansCache.set(ds, out);
  return out;
}

/**
 * Averages with each data year weighted by `weights` (summing to 1), e.g. by how often a sampling
 * method visits it (`samplingWeights`). Cash averages over the years that have cash data.
 */
export function weightedMeans(ds: MarketDataset, weights: ArrayLike<number>): DatasetMeans {
  const s = ds.series;
  const n = s.inflation.length;
  let infl = 0;
  let eq = 0;
  let div = 0;
  let bond = 0;
  let by = 0;
  let cash = 0;
  let cashW = 0;
  for (let k = 0; k < n; k++) {
    const w = weights[k] ?? 0;
    const i = s.inflation[k]!;
    infl += w * i;
    eq += w * logReal(s.stocks[k]! + s.dividendYield[k]!, i);
    div += w * s.dividendYield[k]!;
    bond += w * logReal(s.bonds[k]! + s.bondYield[k]!, i);
    by += w * s.bondYield[k]!;
    const c = s.cash[k];
    if (typeof c === "number") {
      cash += w * logReal(c, i);
      cashW += w;
    }
  }
  return {
    inflation: infl,
    equityLogReal: eq,
    dividendYield: div,
    bondLogReal: bond,
    bondYield: by,
    cashLogReal: cashW > 0 ? cash / cashW : null,
  };
}

/**
 * How often, on average, a historical sampling method uses each data year over a run of `periods`
 * years (weights summing to 1). The methods do not use every year equally: random start years
 * restart only when a run reaches the last year, so later years come up more often; blocks and
 * start-year windows use the middle years more than the ends. Shifting history by these weighted
 * averages (not the plain ones) makes the simulated compound average return equal the plan's for
 * each method.
 * `historical-sequential` weighs every full-length window equally, even when a run is limited to some
 * start years, so a backtest of one start year still shows whether that era was good or bad.
 */
export function samplingWeights(
  settings: Pick<MonteCarloSettings, "method" | "blockLength">,
  n: number,
  periods: number,
): Float64Array {
  const w = new Float64Array(n);
  if (n <= 0 || periods <= 0) return w;
  switch (settings.method) {
    case "historical-random-restart": {
      // Distribution of the data year at each step: uniform first, then step forward, restarting
      // uniformly from the last year (samplers.ts historicalYearIndexes).
      let d = new Float64Array(n).fill(1 / n);
      for (let j = 0; j < periods; j++) {
        for (let k = 0; k < n; k++) w[k]! += d[k]! / periods;
        const next = new Float64Array(n);
        const restart = d[n - 1]! / n;
        for (let k = 0; k < n; k++) next[k] = (k > 0 ? d[k - 1]! : 0) + restart;
        d = next;
      }
      return w;
    }
    case "block-bootstrap": {
      const len = Math.min(settings.blockLength, n);
      const starts = n - len + 1;
      const full = Math.floor(periods / len);
      const rest = periods % len;
      for (let s = 0; s < starts; s++)
        for (let t = 0; t < len; t++) w[s + t]! += (full + (t < rest ? 1 : 0)) / (starts * periods);
      return w;
    }
    case "historical-sequential": {
      const windows = n - periods + 1;
      if (windows < 1) return w.fill(1 / n);
      for (let s = 0; s < windows; s++)
        for (let t = 0; t < periods; t++) w[s + t]! += 1 / (windows * periods);
      return w;
    }
    default:
      return w.fill(1 / n);
  }
}

/** Which series vary per trial (`MonteCarloSettings.vary`). */
type Vary = MonteCarloSettings["vary"];

/**
 * One simulated year from data year `k`, shifted to the plan's rates `target` (nominal, as in the
 * deterministic projection). `base` is the plan's rate for series that do not vary. Crypto and
 * `sourceYear` are left to the caller.
 */
export function adjustedYear(
  ds: MarketDataset,
  k: number,
  target: MarketPeriod,
  base: MarketPeriod,
  v: Vary,
  m: DatasetMeans = datasetMeans(ds),
): Omit<MarketPeriod, "crypto"> {
  const s = ds.series;
  const histInf = s.inflation[k]!;
  const inflation = v.inflation ? histInf + (target.inflation - m.inflation) : base.inflation;

  // 1 + real return is multiplied by this factor in every year (see the module comment).
  const factor = (target: number, targetInflation: number, meanLog: number) =>
    Math.exp(logReal(target, targetInflation) - meanLog);
  const shift = (histNominal: number, f: number) =>
    nominal((1 + real(histNominal, histInf)) * f - 1, inflation);
  const equityFactor = factor(
    target.stocks + target.dividendYield,
    target.inflation,
    m.equityLogReal,
  );
  const dividendYield = v.dividends
    ? m.dividendYield > 0
      ? (s.dividendYield[k]! * target.dividendYield) / m.dividendYield
      : target.dividendYield
    : base.dividendYield;
  const stocks = v.stocks
    ? shift(s.stocks[k]! + s.dividendYield[k]!, equityFactor) - dividendYield
    : base.stocks;

  const bondFactor = factor(target.bonds + target.bondYield, target.inflation, m.bondLogReal);
  const bondYield = v.bonds
    ? m.bondYield > 0
      ? (s.bondYield[k]! * target.bondYield) / m.bondYield
      : target.bondYield
    : base.bondYield;
  const bonds = v.bonds ? shift(s.bonds[k]! + s.bondYield[k]!, bondFactor) - bondYield : base.bonds;

  const histCash = s.cash[k];
  const cash =
    typeof histCash === "number" && m.cashLogReal !== null
      ? shift(histCash, factor(target.cash, target.inflation, m.cashLogReal))
      : base.cash;

  return { stocks, dividendYield, bonds, bondYield, cash, inflation };
}

/** Whether a run with these settings replays adjusted history. */
export function usesAdjustedHistory(
  settings: Pick<MonteCarloSettings, "method" | "historicalReturns">,
): boolean {
  return settings.method !== "normal" && settings.historicalReturns === "plan-assumptions";
}

/**
 * The plain-language label shown wherever a chance of success from adjusted history is shown (web
 * app, reports, partner summary, API and MCP results), or null when the run used history as recorded
 * or random returns. `short` fits under a figure in a tile; `label` is the full sentence.
 */
export function historicalReturnsLabels(
  settings: Pick<MonteCarloSettings, "method" | "historicalReturns" | "dataset">,
): { label: string; short: string } | null {
  if (!usesAdjustedHistory(settings)) return null;
  let ds: MarketDataset | null = null;
  try {
    ds = getMarketDataset(settings.dataset);
  } catch {
    ds = null;
  }
  const region = ds ? (ds.region === "GB" ? "UK" : "US") : null;
  const history = ds ? `${region} market history ${ds.firstYear}-${ds.lastYear}` : "market history";
  return {
    label: `Uses the ups and downs of ${history}, adjusted so average returns match this plan's assumptions.`,
    short: `${region ? `${region} history` : "History"} adjusted to this plan's returns`,
  };
}

/** The full sentence of `historicalReturnsLabels`, or null. */
export function historicalReturnsLabel(
  settings: Pick<MonteCarloSettings, "method" | "historicalReturns" | "dataset">,
): string | null {
  return historicalReturnsLabels(settings)?.label ?? null;
}
