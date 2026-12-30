/**
 * One time axis for the plan editor's chart and timeline. Both draw a row-label gutter on the left
 * and the same month-to-pixel scale after it, so a bar that ends in 2035 sits under 2035 on the
 * chart. Months are month indices (year × 12 + month − 1), as in state/resolve.ts.
 */
import type { ProjectionResult, ValueBasis } from "@glideworth/core";
import { type BalanceMetric, total, withdrawableCash } from "../../../lib/money";
import { monthIndex } from "../state/finance-math";

export type TimeRange = "next-5" | "next-10" | "next-15" | "whole";

/** Space after the plot so the last year label and bar ends are not cut off. */
export const AXIS_RIGHT = 12;
/** Horizontal padding inside the chart and timeline cards (both must use it). */
export const CARD_PAD = 12;

/** The row-label gutter: narrower on phones so the plot keeps most of the width. */
export function gutterFor(width: number): number {
  return width < 520 ? 76 : 108;
}

/** How many years each range shows; the whole plan has no limit. */
export const RANGE_YEARS: Record<TimeRange, number | null> = {
  "next-5": 5,
  "next-10": 10,
  "next-15": 15,
  whole: null,
};

/** The months shown for a range: the whole plan, or its first 5, 10 or 15 years. `end` is exclusive. */
export function visibleRange(
  start: number,
  end: number,
  range: TimeRange,
): { start: number; end: number } {
  const planEnd = Math.max(end, start + 12);
  const years = RANGE_YEARS[range];
  if (years === null) return { start, end: planEnd };
  return { start, end: Math.min(planEnd, start + years * 12) };
}

export interface TimeScale {
  start: number;
  end: number;
  /** Width of the row-label gutter, in px. */
  gutter: number;
  /** Width of the plot (after the gutter, before AXIS_RIGHT), in px. */
  width: number;
  /** Pixels per month. */
  ppm: number;
  /** Month → px from the plot's left edge, clamped to the range. */
  x: (month: number) => number;
  /** Px from the plot's left edge → month (not clamped). */
  monthAt: (px: number) => number;
}

/**
 * The scale for a card `outerWidth` px wide (padding included). `gutter` defaults to the timeline's
 * row-label width; a chart with no timeline under it only needs room for its money axis.
 */
export function timeScale(
  range: { start: number; end: number },
  outerWidth: number,
  gutter = gutterFor(outerWidth),
): TimeScale {
  const width = Math.max(40, outerWidth - 2 * CARD_PAD - gutter - AXIS_RIGHT);
  const span = Math.max(1, range.end - range.start);
  const ppm = width / span;
  return {
    start: range.start,
    end: range.end,
    gutter,
    width,
    ppm,
    x: (m) => (Math.min(Math.max(m, range.start), range.end) - range.start) * ppm,
    monthAt: (px) => range.start + px / ppm,
  };
}

/** Years to label: a step of 1, 2, 5 or 10 years that keeps labels about 44px apart. */
export function yearTicks(scale: TimeScale, minGap = 44): number[] {
  const perYear = scale.ppm * 12;
  const step = [1, 2, 5, 10, 20].find((s) => s * perYear >= minGap) ?? 20;
  const first = Math.ceil(scale.start / 12 / step) * step;
  const out: number[] = [];
  for (let y = first; y * 12 <= scale.end; y += step) out.push(y);
  return out;
}

export interface PeriodPoint {
  /** Index into result.periods. */
  index: number;
  year: number;
  startMonth: number;
  /** Month index of the period's END: net worth is a year-end balance. */
  month: number;
  value: number;
  balances: Record<BalanceMetric, number>;
  shortfall: number;
  openingCash?: number;
  ages: Record<string, number>;
}

/** One point per projected period, placed at the period's end. */
export function periodPoints(
  result: ProjectionResult | null,
  basis: ValueBasis,
  metric: BalanceMetric = "netWorth",
): PeriodPoint[] {
  return (result?.periods ?? []).map((p, index) => {
    const balances = {
      netWorth: total(p, "netWorth", basis),
      liquidNetWorth: total(p, "liquidNetWorth", basis),
      withdrawableCash: withdrawableCash(p, basis),
    };
    return {
      index,
      year: p.year,
      startMonth: monthIndex(p.startMonth),
      month: monthIndex(p.startMonth) + p.months,
      balances,
      value: balances[metric],
      shortfall: total(p, "shortfall", basis),
      ...(index === 0
        ? {
            openingCash: p.accounts.reduce(
              (sum, a) => (a.category === "cash" ? sum + a.opening : sum),
              0,
            ),
          }
        : {}),
      ages: p.ages,
    };
  });
}

/** The point nearest a month, or null when there are none. */
export function nearestPoint(points: PeriodPoint[], month: number): PeriodPoint | null {
  let best: PeriodPoint | null = null;
  for (const p of points)
    if (!best || Math.abs(p.month - month) < Math.abs(best.month - month)) best = p;
  return best;
}

/** Points inside a range, plus one on each side so the line runs to the plot's edges. */
export function pointsInRange(points: PeriodPoint[], range: { start: number; end: number }) {
  const first = points.findIndex((p) => p.month >= range.start);
  if (first < 0) return points.slice(-1);
  let last = points.findIndex((p) => p.month > range.end);
  if (last < 0) last = points.length - 1;
  return points.slice(Math.max(0, first - 1), last + 1);
}
