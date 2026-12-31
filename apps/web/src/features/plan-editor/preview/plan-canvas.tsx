/**
 * The plan editor's pinned chart: what you have over time, on the same time axis as the timeline
 * below it. After an edit it keeps the projection from before as a dashed line and says what moved,
 * with an Undo. Hovering, or focusing the chart and using the arrow keys, picks a year; the timeline
 * draws the same line.
 */
import {
  type Plan,
  type ProjectionResult,
  retirementMilestone,
  type ValueBasis,
} from "@glideworth/core";
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Undo2, X } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { create } from "zustand";
import { Link } from "@tanstack/react-router";
import { Chart } from "../../../components/charts/echarts";
import { missingFxRateInfo } from "../../../components/charts/states";
import { labelWidth } from "../../../components/charts/label-layout";
import { axisStyle, baseOption, type ChartTokens } from "../../../components/charts/tokens";
import { Button } from "../../../components/ui/button";
import { Segmented } from "../../../components/ui/segmented";
import { cn } from "../../../lib/cn";
import { PrivateText } from "../../../components/ui/private-text";
import { BALANCE_LABELS, BALANCE_DEFINITIONS, fundingNote } from "../../../lib/liquidity";
import { formatMoney, speakAmounts } from "../../../lib/format";
import type { BalanceMetric } from "../../../lib/money";
import { Select } from "../../../components/ui/select";
import { usePreferences, useUpdatePreferences } from "../../../lib/preferences";
import { useMediaQuery } from "../../../lib/use-media";
import { useFormat } from "../../../lib/workspace";
import { useUi } from "../../../stores/ui";
import { undo } from "../state/doc-store";
import { formatMonthIndex, resolveRef, type TimeContext } from "../state/resolve";
import {
  chanceChip,
  describeEdit,
  type LastChange,
  type OutcomeChip,
  outcomeChips,
  sameProjection,
} from "./change-note";
import { useChangeChance } from "./use-change-chance";
import { dismissChange, usePreview } from "./use-live-projection";
import {
  AXIS_RIGHT,
  CARD_PAD,
  nearestPoint,
  type PeriodPoint,
  periodPoints,
  pointsInRange,
  type TimeRange,
  type TimeScale,
  yearTicks,
} from "./time-axis";

// ---------------------------------------------------------------------------------------------
// Remembered per person
// ---------------------------------------------------------------------------------------------

export function usePlanCanvasPrefs(): {
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  range: TimeRange;
  setRange: (r: TimeRange) => void;
} {
  const { prefs } = usePreferences();
  const update = useUpdatePreferences();
  return {
    collapsed: prefs.planChart === "collapsed",
    setCollapsed: (v) => update.mutate({ planChart: v ? "collapsed" : "shown" }),
    range: prefs.planTimeRange ?? "next-15",
    setRange: (r) => update.mutate({ planTimeRange: r }),
  };
}

export const RANGE_OPTIONS: { value: TimeRange; label: string }[] = [
  { value: "next-5", label: "5 years" },
  { value: "next-10", label: "10 years" },
  { value: "next-15", label: "15 years" },
  { value: "whole", label: "Whole plan" },
];

// ---------------------------------------------------------------------------------------------
// The year being looked at (shared with the timeline)
// ---------------------------------------------------------------------------------------------

// The line can sit on an event while the balance still belongs to the end of its period.
export const useTimeCursor = create<{ month: number | null; periodEnd: number | null }>(() => ({
  month: null,
  periodEnd: null,
}));

function setCursor(month: number | null, periodEnd = month) {
  useTimeCursor.setState({ month, periodEnd });
}

// ---------------------------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------------------------

const BALANCE_OPTIONS = (Object.keys(BALANCE_LABELS) as BalanceMetric[]).map((value) => ({
  value,
  label: BALANCE_LABELS[value],
}));

export function BalanceSelector() {
  const metric = useUi((s) => s.balanceMetric);
  const setMetric = useUi((s) => s.setBalanceMetric);
  return (
    <Select
      aria-label="Balance shown"
      value={metric}
      onValueChange={setMetric}
      options={BALANCE_OPTIONS}
      className="w-[211px]"
    />
  );
}

export function FundingNote({
  result,
  basis,
  breakdown = false,
}: {
  result: ProjectionResult | null;
  basis: ValueBasis;
  breakdown?: boolean;
}) {
  const metric = useUi((s) => s.balanceMetric);
  const f = useFormat();
  const gap = result && fundingNote(result, basis, f);
  return (
    <div className="mt-1 text-[11.5px] text-ink-3">
      <p>
        Period-end balances. {BALANCE_DEFINITIONS[breakdown ? "netWorth" : metric]}{" "}
        {result?.summary.success ? "All years funded. " : null}
        Annual totals can hide monthly cash gaps.
      </p>
      {gap && (
        <p className="mt-1 text-ink-2">
          <PrivateText>{gap}</PrivateText>
        </p>
      )}
    </div>
  );
}

export function PlanCanvas({
  plan,
  tctx,
  scale,
}: {
  plan: Plan;
  tctx: TimeContext;
  scale: TimeScale;
}) {
  const { running, invalid, error, result, change } = usePreview();
  const prefs = usePlanCanvasPrefs();
  const basis = useUi((s) => s.basis);
  const phone = !useMediaQuery("(min-width: 640px)");
  const height = phone ? 160 : 220;
  return (
    <section
      aria-label="Your money over time"
      className="rounded-[var(--radius-card)] border border-border bg-surface shadow-card"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2">
        <button
          type="button"
          onClick={() => prefs.setCollapsed(!prefs.collapsed)}
          aria-expanded={!prefs.collapsed}
          className="flex items-center gap-1.5 text-[13.5px] font-semibold pointer-coarse:min-h-11"
        >
          {prefs.collapsed ? (
            <ChevronRight className="size-4 text-ink-3" />
          ) : (
            <ChevronDown className="size-4 text-ink-3" />
          )}
          What you have over time
          <span className="text-[12px] font-normal text-ink-3">
            · {basis === "real" ? "today's money" : "future money"}
          </span>
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <BalanceSelector />
          <span className="flex items-center gap-1 text-[11.5px] text-ink-3" aria-live="polite">
            {invalid ? (
              <span className="text-warning">Paused: fix highlighted fields</span>
            ) : running ? (
              <>
                <Loader2 className="size-3 animate-spin" /> Updating
              </>
            ) : null}
          </span>
          <Segmented
            size="sm"
            aria-label="Time shown"
            value={prefs.range}
            onChange={prefs.setRange}
            options={RANGE_OPTIONS}
          />
        </div>
      </header>
      {error ? (
        <div
          role="alert"
          className="mx-3 mb-2 flex items-start gap-2 rounded-lg border border-negative/30 bg-negative-soft px-3 py-2 text-[12px] text-negative"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <PreviewError error={error} />
        </div>
      ) : null}
      <ChangeNote tctx={tctx} change={change} basis={basis} />
      {prefs.collapsed ? null : (
        <div className="pb-2" style={{ paddingInline: CARD_PAD }}>
          <CanvasChart
            plan={plan}
            tctx={tctx}
            scale={scale}
            result={result}
            change={change}
            basis={basis}
            height={height}
          />
          <FundingNote result={result} basis={basis} />
          <Legend change={!!change && !sameProjection(change.before.result, change.after.result)} />
        </div>
      )}
    </section>
  );
}

function Legend({ change }: { change: boolean }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-3">
      <span className="inline-flex items-center gap-1.5">
        <span className="h-0.5 w-3.5 rounded bg-accent" /> Your plan now
      </span>
      {change ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0 w-3.5 border-t border-dashed border-ink-3" /> Before your change
        </span>
      ) : null}
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2 rotate-45 rounded-[1px] bg-ochre" /> Milestone
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-negative" /> Shortfall
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The note
// ---------------------------------------------------------------------------------------------

function ChangeNote({
  tctx,
  change,
  basis,
}: {
  tctx: TimeContext;
  change: LastChange | null;
  basis: ValueBasis;
}) {
  const f = useFormat();
  const chance = useChangeChance(change);
  const what = useMemo(
    () =>
      change
        ? describeEdit(change.before.plan, change.after.plan, {
            moneyIn: f.moneyIn,
            currency: f.currency,
            resolve: (r) => resolveRef(r, tctx),
            month: (m) => formatMonthIndex(m, f.locale),
          })
        : null,
    [change, f, tctx],
  );
  const chips = useMemo(() => {
    if (!change) return [];
    const out: OutcomeChip[] = outcomeChips(change.before.result, change.after.result, basis, (v) =>
      f.money(v, true),
    );
    const c = chanceChip(chance.before, chance.after, (v) => f.percent(v, 0));
    if (c) out.push(c);
    return out;
  }, [change, basis, f, chance.before, chance.after]);
  return (
    // Always mounted, so screen readers announce a new note politely.
    <div aria-live="polite" aria-atomic="true">
      {change && what ? (
        <div
          key={change.id}
          className="mx-3 mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-border bg-surface-2/50 px-3 py-2 text-[12.5px]"
        >
          <div className="min-w-0">
            <span className="text-ink-3">{what.subject ? "You changed " : ""}</span>
            <b className="font-semibold text-ink">
              {what.subject ?? "Your last change"}
              {what.from && what.to ? (
                <span className="num">
                  : {what.from} → {what.to}
                </span>
              ) : null}
            </b>
          </div>
          <ul className="flex flex-wrap gap-1.5" aria-label="What changed">
            {chips.map((c) => (
              <Chip key={c.id} chip={c} />
            ))}
            {chance.pending ? (
              <li className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-0.5 text-[12px] text-ink-3">
                <Loader2 className="size-3 animate-spin" /> Checking chance it lasts…
              </li>
            ) : null}
            {!chips.length && !chance.pending ? (
              <li className="text-[12px] text-ink-3">The headline numbers stayed the same.</li>
            ) : null}
          </ul>
          <div className="ml-auto flex items-center gap-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                for (let i = 0; i < change.steps; i++) undo();
              }}
            >
              <Undo2 /> Undo
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Dismiss this note"
              onClick={dismissChange}
            >
              <X />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Chip({ chip }: { chip: OutcomeChip }) {
  return (
    <li className="num inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-0.5 text-[12px] whitespace-nowrap text-ink-2 ring-1 ring-border">
      {chip.label}: {chip.from} → <b className="font-semibold text-ink">{chip.to}</b>
    </li>
  );
}

// ---------------------------------------------------------------------------------------------
// The chart
// ---------------------------------------------------------------------------------------------

const MARK_SIZE = 10;

export interface Mark {
  id: string;
  name: string;
  month: number;
  value: number;
  label: boolean;
}

/**
 * Keeps the names drawn above milestone markers from printing over each other. Labelled marks in the
 * same month (a couple retiring together) share one name, "Retirement"; a labelled mark whose name
 * would still run into the one before it keeps its marker and loses its name.
 */
export function separateMarkLabels(marks: Mark[], x: (month: number) => number, gap = 6): Mark[] {
  const out = marks.map((m) => ({ ...m }));
  const labelled = out.filter((m) => m.label).sort((a, b) => a.month - b.month);
  let kept: Mark | null = null;
  for (const m of labelled) {
    if (kept && kept.month === m.month) {
      kept.name = "Retirement";
      m.label = false;
      continue;
    }
    if (kept) {
      const keptRight = x(kept.month) + labelWidth(kept.name) / 2;
      const left = x(m.month) - labelWidth(m.name) / 2;
      if (left < keptRight + gap) {
        m.label = false;
        continue;
      }
    }
    kept = m;
  }
  return out;
}

/** Net worth at a month, read off the line between the two nearest year-end points. */
export function valueAt(points: PeriodPoint[], month: number): number | null {
  if (!points.length) return null;
  if (month <= points[0]!.month) return points[0]!.value;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (month <= b.month)
      return a.value + ((b.value - a.value) * (month - a.month)) / (b.month - a.month);
  }
  return points[points.length - 1]!.value;
}

/** When the plan's primary person stops working (the engine's retirement year), as a month index. */
export function retiredFrom(plan: Plan, tctx: TimeContext): number | null {
  const m = retirementMilestone(plan.milestones, tctx.people);
  return m?.enabled ? (tctx.milestoneMonth[m.id] ?? null) : null;
}

/**
 * What you have over time as one line, with milestones marked. Shared by the plan editor's pinned
 * chart and the Results page in Simple view.
 */
export function CanvasChart({
  plan,
  tctx,
  scale,
  result,
  change,
  basis,
  height,
  shadeRetired = false,
  onPick,
}: {
  plan: Plan;
  tctx: TimeContext;
  scale: TimeScale;
  result: ProjectionResult | null;
  change: LastChange | null;
  basis: ValueBasis;
  height: number;
  /** Shade the years after the primary person stops working, labelled "Retired". */
  shadeRetired?: boolean;
  /** Called with a period index when a year is clicked, or Enter is pressed on it. */
  onPick?: (periodIndex: number) => void;
}) {
  const f = useFormat();
  const metric = useUi((s) => s.balanceMetric);
  const label = BALANCE_LABELS[metric];
  const points = useMemo(() => periodPoints(result, basis, metric), [result, basis, metric]);
  const showBefore = !!change && !sameProjection(change.before.result, change.after.result);
  const beforePoints = useMemo(
    () => (showBefore && change ? periodPoints(change.before.result, basis, metric) : []),
    [showBefore, change, basis, metric],
  );
  const marks = useMemo<Mark[]>(
    () =>
      separateMarkLabels(
        plan.milestones
          .filter((m) => m.enabled)
          .flatMap((m) => {
            const at = tctx.milestoneMonth[m.id];
            if (at == null || at < scale.start || at > scale.end) return [];
            const v = valueAt(points, at);
            return v === null
              ? []
              : [
                  {
                    id: m.id,
                    name: f.hidden ? "Milestone" : m.name,
                    month: at,
                    value: v,
                    label: m.kind === "retirement",
                  },
                ];
          }),
        scale.x,
      ),
    [plan.milestones, tctx, scale, points, f.hidden],
  );
  const retired = shadeRetired ? retiredFrom(plan, tctx) : null;
  const build = useCallback(
    (t: ChartTokens) =>
      buildOption(t, {
        scale,
        points: pointsInRange(points, scale),
        before: pointsInRange(beforePoints, scale),
        shortfall: result
          ? points.filter((p) => result.periods[p.index]!.status === "shortfall")
          : [],
        marks,
        retired: retired !== null && retired < scale.end ? Math.max(retired, scale.start) : null,
        locale: f.locale,
        currency: f.currency,
      }),
    [scale, points, beforePoints, result, marks, retired, f.locale, f.currency],
  );
  if (!result)
    return <div style={{ height }} className="animate-pulse rounded-lg bg-surface-2/60" />;
  return (
    <div className="relative" style={{ height }}>
      <Chart
        build={build}
        height={height}
        ariaLabel={`${label} at period end, ${basis === "real" ? "in today's money" : "in future money"}${showBefore ? ", with the line from before your last change" : ""}`}
      />
      <Cursor
        scale={scale}
        tctx={tctx}
        points={points}
        metric={metric}
        before={showBefore ? beforePoints : null}
        marks={marks}
        height={height}
        onPick={onPick}
      />
    </div>
  );
}

const PLOT_TOP = 10;
const PLOT_BOTTOM = 22;

function buildOption(
  t: ChartTokens,
  o: {
    scale: TimeScale;
    points: PeriodPoint[];
    before: PeriodPoint[];
    shortfall: PeriodPoint[];
    marks: Mark[];
    /** Month the retired shading starts at, or null for none. */
    retired: number | null;
    locale: string;
    currency: string;
  },
) {
  const ax = axisStyle(t);
  const ticks = yearTicks(o.scale).map((y) => y * 12);
  const xy = (p: { month: number; value: number }) => [p.month, p.value];
  return {
    ...baseOption(t),
    animationDuration: 260,
    grid: {
      left: o.scale.gutter,
      right: AXIS_RIGHT,
      top: PLOT_TOP,
      bottom: PLOT_BOTTOM,
      containLabel: false,
    },
    legend: { show: false },
    tooltip: { show: false },
    xAxis: {
      type: "value",
      min: o.scale.start,
      max: o.scale.end,
      ...ax,
      splitLine: { show: false },
      axisTick: { show: true, customValues: ticks, lineStyle: { color: t.border } },
      axisLabel: {
        ...ax.axisLabel,
        customValues: ticks,
        formatter: (v: number) => String(Math.round(v / 12)),
      },
    },
    yAxis: {
      type: "value",
      ...ax,
      splitNumber: 4,
      // Stop just above the highest point instead of at the next round number, which could leave a
      // fifth of the chart empty. A plan that never goes above zero tops out at zero.
      max: (v: { max: number }) => (v.max > 0 ? v.max * 1.08 : 0),
      axisLabel: {
        ...ax.axisLabel,
        formatter: (v: number) =>
          formatMoney(v, { locale: o.locale, currency: o.currency, compact: true }),
      },
    },
    series: [
      {
        name: "Before your change",
        type: "line",
        symbol: "none",
        silent: true,
        smooth: 0.2,
        clip: true,
        lineStyle: { width: 1.5, color: t.ink3, type: "dashed" },
        itemStyle: { color: t.ink3 },
        data: o.before.map(xy),
        z: 1,
      },
      {
        name: "Your plan now",
        type: "line",
        symbol: "none",
        silent: true,
        smooth: 0.2,
        clip: true,
        lineStyle: { width: 2, color: t.accent },
        itemStyle: { color: t.accent },
        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: `${t.accent}33` },
              { offset: 1, color: `${t.accent}00` },
            ],
          },
        },
        data: o.points.map(xy),
        ...(o.retired !== null
          ? {
              markArea: {
                silent: true,
                itemStyle: { color: t.ink, opacity: t.theme === "dark" ? 0.06 : 0.045 },
                label: {
                  show: true,
                  position: "insideBottom",
                  distance: 4,
                  color: t.ink3,
                  fontSize: 11,
                },
                data: [[{ name: "Retired", xAxis: o.retired }, { xAxis: o.scale.end }]],
              },
            }
          : {}),
        z: 2,
      },
      {
        name: "Shortfall",
        type: "scatter",
        silent: true,
        symbolSize: 6,
        clip: true,
        itemStyle: { color: t.negative },
        data: o.shortfall.map(xy),
        z: 3,
      },
      {
        name: "Milestones",
        type: "scatter",
        silent: true,
        symbol: "diamond",
        symbolSize: MARK_SIZE,
        clip: false,
        itemStyle: { color: t.ochre, borderColor: t.surface, borderWidth: 1.5 },
        label: {
          show: false,
          position: "top",
          distance: 6,
          color: t.ink,
          fontSize: 11,
          formatter: "{b}",
        },
        data: o.marks.map((m) => ({
          name: m.name,
          value: [m.month, m.value],
          // Near the right edge the name sits to the left of the marker so it is not cut off.
          label: {
            show: m.label,
            ...(o.scale.x(m.month) > o.scale.width - 70 ? { position: "left" } : {}),
          },
        })),
        z: 4,
      },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// The year cursor: mouse, touch and keyboard
// ---------------------------------------------------------------------------------------------

function Cursor({
  metric,
  scale,
  tctx,
  points,
  before,
  marks,
  height,
  onPick,
}: {
  scale: TimeScale;
  tctx: TimeContext;
  points: PeriodPoint[];
  metric: BalanceMetric;
  before: PeriodPoint[] | null;
  marks: Mark[];
  height: number;
  onPick?: ((periodIndex: number) => void) | undefined;
}) {
  const f = useFormat();
  const month = useTimeCursor((s) => s.month);
  const periodEnd = useTimeCursor((s) => s.periodEnd);
  const ref = useRef<HTMLDivElement>(null);
  const visible = useMemo(
    () => points.filter((p) => p.month >= scale.start && p.month <= scale.end),
    [points, scale.start, scale.end],
  );
  const point = periodEnd === null ? null : nearestPoint(visible, periodEnd);
  useEffect(() => () => setCursor(null), []);

  const pointerTarget = (px: number) => {
    // Use the diamond's horizontal footprint, independent of the time range.
    let hit: Mark | undefined;
    let distance = MARK_SIZE / 2;
    for (const mark of marks) {
      const dx = Math.abs(scale.x(mark.month) - px);
      if (dx <= distance) {
        hit = mark;
        distance = dx;
      }
    }
    if (hit) {
      const month = hit.month;
      const period = visible.find((p) => p.startMonth <= month && month < p.month);
      if (period) return { month, period };
    }
    const period = nearestPoint(visible, scale.monthAt(px));
    return { month: period?.month ?? null, period };
  };
  const setFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const target = pointerTarget(e.clientX - e.currentTarget.getBoundingClientRect().left);
    setCursor(target.month, target.period?.month ?? null);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!visible.length) return;
    if (onPick && (e.key === "Enter" || e.key === " ") && point) {
      e.preventDefault();
      onPick(point.index);
      return;
    }
    const i = point ? visible.indexOf(point) : 0;
    const to = {
      ArrowRight: i + 1,
      ArrowUp: i + 1,
      ArrowLeft: i - 1,
      ArrowDown: i - 1,
      PageUp: i + 5,
      PageDown: i - 5,
      Home: 0,
      End: visible.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setCursor(visible[Math.max(0, Math.min(visible.length - 1, to))]!.month);
  };

  const text = point
    ? describePoint(point, tctx, before, marks, (v) => f.money(v), metric, f.locale, f.hidden)
    : null;
  const x = month === null ? 0 : scale.x(month);
  const flip = x > scale.width - 240;
  return (
    <>
      <div
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label="Year on the chart and timeline"
        aria-valuemin={visible[0]?.year}
        aria-valuemax={visible[visible.length - 1]?.year}
        aria-valuenow={point?.year ?? visible[0]?.year}
        aria-valuetext={
          text
            ? `${text.spoken}${onPick ? ". Press Enter to open this year" : ""}`
            : "Use the arrow keys to move through the years"
        }
        className="absolute rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus"
        style={{
          left: scale.gutter,
          top: 0,
          width: scale.width,
          height: height - PLOT_BOTTOM + 6,
          touchAction: "pan-y",
        }}
        onPointerMove={setFromPointer}
        onPointerDown={setFromPointer}
        onClick={
          onPick
            ? (e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const { period } = pointerTarget(e.clientX - r.left);
                if (period) onPick(period.index);
              }
            : undefined
        }
        onPointerLeave={() => {
          if (document.activeElement !== ref.current) setCursor(null);
        }}
        onFocus={() => {
          if (month === null && visible[0]) setCursor(visible[0].month);
        }}
        onBlur={() => setCursor(null)}
        onKeyDown={onKey}
      />
      {point && text ? (
        <>
          <div
            aria-hidden
            data-testid="chart-cursor"
            className="pointer-events-none absolute w-px bg-ink/45"
            style={{
              left: scale.gutter + x,
              top: PLOT_TOP - 4,
              height: height - PLOT_TOP - PLOT_BOTTOM + 4,
            }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute z-10 w-max max-w-[min(230px,90%)] rounded-md border border-border bg-surface px-2 py-1 text-[11.5px] leading-snug shadow-pop"
            style={{
              top: 2,
              left: scale.width < 460 ? 0 : flip ? undefined : scale.gutter + x + 8,
              right:
                scale.width < 460 ? undefined : flip ? scale.width - x + 8 + AXIS_RIGHT : undefined,
            }}
          >
            {text.lines}
          </div>
        </>
      ) : null}
    </>
  );
}

function describePoint(
  p: PeriodPoint,
  tctx: TimeContext,
  before: PeriodPoint[] | null,
  marks: Mark[],
  money: (v: number) => string,
  metric: BalanceMetric,
  locale: string,
  hidden: boolean,
): { lines: ReactNode; spoken: string } {
  const ages = tctx.people
    .filter((x) => p.ages[x.id] !== undefined)
    .map((x, i) => {
      const age = Math.floor(p.ages[x.id]!);
      return tctx.people.length > 1
        ? `${hidden ? "Person " + (i + 1) : x.name} ${age}`
        : `age ${age}`;
    })
    .join(", ");
  const was = before?.find((b) => b.month === p.month);
  const here = marks.filter((m) => m.month >= p.startMonth && m.month < p.month).map((m) => m.name);
  const partial = p.month - p.startMonth < 12;
  const head =
    !partial && p.month % 12 === 0
      ? `End of ${p.year}`
      : `End of ${formatMonthIndex(p.month - 1, locale)}${partial ? " · partial year" : ""}`;
  const ageLine = ages ? `Ages at ${formatMonthIndex(p.startMonth, locale)} · ${ages}` : null;
  const balances = BALANCE_OPTIONS.map(({ label, value }) => ({
    value,
    text: `${label} ${money(p.balances[value])}`,
  }));
  const opening =
    p.openingCash === undefined
      ? null
      : `Opening cash (all accounts) ${money(p.openingCash)} · ${formatMonthIndex(p.startMonth, locale)}`;
  const gap = p.shortfall > 0 ? `Shortfall ${money(p.shortfall)}` : null;
  const spoken = [
    head,
    ageLine,
    opening,
    ...balances.map((b) => b.text),
    gap,
    was ? `${money(was.value)} before your change` : null,
    here.length ? here.join(", ") : null,
  ]
    .filter(Boolean)
    .join(". ");
  return {
    spoken: speakAmounts(spoken),
    lines: (
      <>
        <div className="num font-semibold whitespace-nowrap text-ink">{head}</div>
        {ageLine ? <div className="num text-ink-3">{ageLine}</div> : null}
        {opening ? <div className="num text-ink-3">{opening}</div> : null}
        {balances.map((b) => (
          <div
            key={b.value}
            className={cn("num text-ink-2", metric === b.value && "font-semibold")}
          >
            {b.text}
          </div>
        ))}
        {gap ? <div className="num text-negative">{gap}</div> : null}
        {was ? (
          <div className="num whitespace-nowrap text-ink-3">Before: {money(was.value)}</div>
        ) : null}
        {here.length ? <div className="text-ochre">{here.join(", ")}</div> : null}
      </>
    ),
  };
}

/** The preview's error in plain words; a missing exchange rate links to where it is entered. */
function PreviewError({ error }: { error: string }) {
  const fx = missingFxRateInfo(error);
  if (!fx) return <span>{error}</span>;
  return (
    <span>
      Part of this plan is in {fx.currency}, and there is no rate yet to turn {fx.currency} into{" "}
      {fx.base}, so it cannot be projected.{" "}
      <Link to="/finances" hash="exchange-rates" className="font-semibold underline">
        Add the {fx.currency} rate
      </Link>
    </span>
  );
}
