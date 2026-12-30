/**
 * The plan timeline: years along the top, each person's age beneath, then milestones, income,
 * spending, saving and one-offs. Every item is a button that opens its editor. One colour per row
 * (the item's name says which it is); a bar's thickness follows its yearly amount within its row;
 * items of a year or less are labelled dots in the One-offs row; labels never overlap. It shares its
 * time scale (gutter and month-to-pixel mapping) with the chart above it, and draws the chart's year
 * cursor. Layout rules: timeline-layout.ts.
 */
import { datedByYear } from "../../results/milestone-date";
import {
  type FxRate,
  fxRateTo,
  FREQUENCY_PER_YEAR,
  type Frequency,
  type Plan,
} from "@glideworth/core";
import { ChevronDown, ChevronRight, Flag, UserRound } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { AppearanceDot } from "../../../components/ui/appearance-picker";
import { cn } from "../../../lib/cn";
import { useFormat } from "../../../lib/workspace";
import { monthFromIndex, timelineYearAge } from "../state/finance-math";
import { amountUnit } from "../state/labels";
import { eventWindow, formatMonthIndex, resolveRef, type TimeContext } from "../state/resolve";
import { annual, eventCurrency, eventFigureRejected } from "../sections/events";
import { useTimeCursor } from "../preview/plan-canvas";
import { AXIS_RIGHT, CARD_PAD, type TimeScale, yearTicks } from "../preview/time-axis";
import {
  barThickness,
  besideSide,
  isOneOff,
  MAX_BAR,
  mergeAdjacent,
  packLanes,
  partAt,
  ROW_COLOR,
  type RowKind,
  type Segment,
} from "./timeline-layout";
import {
  type Extent,
  labelExtent,
  labelWidth,
  stackLabels,
} from "../../../components/charts/label-layout";

export type TimelineTarget = { kind: "income" | "expense" | "milestone" | "flow"; id: string };

interface Item {
  id: string;
  name: string;
  kind: RowKind;
  start: number;
  end: number;
  open: boolean;
  once: boolean;
  enabled: boolean;
  /** The amount as shown ("$5,200/mo"), or "" when there is none to show. */
  amount: string;
  /** Yearly amount in the household currency, for the bar's thickness; null when unknown. */
  yearly: number | null;
  /** Items with the same key that follow each other are drawn as one bar. */
  key: string;
}

interface DrawnBar extends Item, Extent {
  parts: Segment[];
  x0: number;
  w: number;
  h: number;
  /** What fits inside the bar: name and amount, the name only, or nothing (label beside it). */
  inside: "full" | "name" | "";
  /** Text beside the bar, and on which side. */
  beside: { text: string; flip: boolean } | null;
}

const LANE_GAP = 4;
const DOT_LINE = 20;
const MILESTONE_LINE = 20;
const MILESTONE_LABEL_MAX = 150;

/** Centre a label on its tick, but keep it inside the plot at either end. */
export function edgeShift(px: number, width: number, half = 15): string {
  return px < half ? "0" : px > width - half ? "-100%" : "-50%";
}

/** What an empty row says: nothing at all, or nothing in the years shown. */
function emptyText(count: number, none: string): string {
  return count ? "Nothing in these years" : none;
}

type FlowT = Plan["flows"][number];

/** A flow's fixed amount and how often, when it has one. */
function flowAmount(fl: FlowT): { value: number; frequency: Frequency } | null {
  const m = fl.kind === "transfer" ? fl.amount : fl.method;
  return m.kind === "amount" ? { value: m.amount.value, frequency: m.frequency } : null;
}

export function Timeline({
  plan,
  tctx,
  scale,
  fx,
  showFlowOrder,
  onOpen,
  collapsed,
  onToggle,
}: {
  plan: Plan;
  tctx: TimeContext;
  scale: TimeScale;
  /** The household currency and today's rates, to compare amounts in different currencies. */
  fx: { base: string; rates: readonly FxRate[] };
  /** Show each saving flow's place in the order ("#2"): while the Flows section is open. */
  showFlowOrder: boolean;
  onOpen: (t: TimelineTarget) => void;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const f = useFormat();
  const cursor = useTimeCursor((s) => s.month);
  const LABEL_W = scale.gutter;
  const planEnd = Math.max(tctx.end, tctx.start + 12);
  const start = scale.start;
  const end = scale.end;
  const width = scale.width;
  const x = scale.x;
  const inView = (b: { start: number; end: number }) => b.start < end && b.end > start;

  // A plan with amounts in more than one currency names every currency by its code ("AED 5,000"),
  // so no amount can be read in the wrong one. Amounts are never converted for display.
  const currencies = new Set(
    [...plan.income, ...plan.expenses].map((e) => e.currency ?? fx.base).concat(fx.base),
  );
  const mixed = currencies.size > 1;
  const money = (v: number, currency: string | undefined) =>
    f.moneyIn(v, currency ?? fx.base, true, mixed);
  const toBaseYearly = (v: number | null, currency: string | undefined) => {
    if (v === null) return null;
    const rate = fxRateTo(fx.rates, currency ?? fx.base, fx.base);
    return rate === null ? null : v * rate;
  };

  const amountLabel = (
    e: Plan["income"][number] | Plan["expenses"][number],
    kind: "income" | "expense",
    omitUnit = false,
  ) => {
    if (eventFigureRejected(kind, e)) return "Invalid";
    const yr = annual(e, plan.income);
    if (e.type === "bonus" && "percentOfSalary" in e && e.percentOfSalary && yr !== null)
      return `≈ ${money(yr, eventCurrency(e, plan.income))}/yr`;
    return `${money(e.amount.value, e.currency)}${omitUnit ? "" : amountUnit(e)}`;
  };

  const eventItems = (
    items: (Plan["income"][number] | Plan["expenses"][number])[],
    kind: "income" | "expense",
  ): Item[] =>
    items.flatMap((e) => {
      const window = eventWindow(e, tctx);
      if (!window) return [];
      const { start: s, end: en, repeat } = window;
      if (en !== null && en <= s) return [];
      const once = e.frequency === "once";
      const count = repeat?.occurrences ?? 1;
      const interval = repeat?.intervalMonths ?? 0;
      const singleMonth = en === s + 1 && e.frequency === "monthly";
      const amount = amountLabel(e, kind, singleMonth);
      // Dense schedules use one labelled span instead of hundreds of overlapping dots.
      const dense = count > 12;
      const label =
        count > 1 ? `${amount} × ${count}` : once || singleMonth ? `${amount} once` : amount;
      return Array.from({ length: dense ? 1 : count }, (_, i) => ({
        id: e.id,
        name: e.name || "Untitled",
        kind,
        start: s + i * interval,
        end: en === null ? planEnd : en + (dense ? count - 1 : i) * interval,
        open: en === null,
        once: !dense && (once || singleMonth),
        enabled: e.enabled,
        amount: dense ? label : count > 1 ? `${amount} (${i + 1}/${count})` : label,
        yearly: toBaseYearly(
          once || singleMonth ? e.amount.value : annual(e, plan.income),
          e.currency,
        ),
        key: count > 1 ? `${kind}|${e.id}|${i}` : `${kind}|${e.name}|${amount}|${e.enabled}`,
      }));
    });

  const flowItems: Item[] = plan.flows.flatMap((fl, i) => {
    const s = resolveRef(fl.range.start, tctx);
    if (s === null) return [];
    const rawEnd = resolveRef(fl.range.end, tctx);
    const en = rawEnd === null ? null : rawEnd + Number(fl.range.endInclusive);
    const a = flowAmount(fl);
    const amount = a
      ? `${money(a.value, undefined)}${amountUnit({ type: "flow", frequency: a.frequency })}`
      : "";
    return [
      {
        id: fl.id,
        // Its place in the saving order leads, so it stays visible on a short bar.
        name: `${showFlowOrder ? `#${i + 1} ` : ""}${fl.name || "Untitled"}`,
        kind: "flow" as const,
        start: s,
        end: en ?? planEnd,
        open: en === null,
        once: false,
        enabled: fl.enabled,
        amount,
        yearly: a ? a.value * FREQUENCY_PER_YEAR[a.frequency] : null,
        // Saving order matters, so flows are never merged.
        key: `flow|${fl.id}`,
      },
    ];
  });

  const all = [
    ...eventItems(plan.income, "income"),
    ...eventItems(plan.expenses, "expense"),
    ...flowItems,
  ].filter(inView);
  const oneOffs = all.filter((b) => isOneOff(b.start, b.end, b.once));
  const long = all.filter((b) => !isOneOff(b.start, b.end, b.once));

  const lay = (kind: RowKind): DrawnBar[][] => {
    const items = mergeAdjacent(long.filter((b) => b.kind === kind));
    const rowMax = Math.max(0, ...items.map((b) => b.yearly ?? 0));
    const bars = items.map((b): DrawnBar => {
      const x0 = x(b.start);
      const w = Math.max(6, x(b.end) - x0);
      const full = b.amount ? `${b.name} ${b.amount}` : b.name;
      const h = barThickness(b.yearly, rowMax);
      if (w >= labelWidth(full) + 14)
        return { ...b, x0, w, h, inside: "full", beside: null, left: x0, right: x0 + w };
      if (w >= labelWidth(b.name) + 14)
        return { ...b, x0, w, h, inside: "name", beside: null, left: x0, right: x0 + w };
      // Too short for its name: the label goes beside the bar, or (no room either side) inside it,
      // cut short with the full text in the tooltip.
      const lw = labelWidth(full);
      const side = besideSide(x0, w, lw, width, 6);
      if (!side) return { ...b, x0, w, h, inside: "name", beside: null, left: x0, right: x0 + w };
      return {
        ...b,
        x0,
        w,
        h,
        inside: "",
        beside: { text: full, flip: side === "left" },
        left: side === "left" ? x0 - 6 - lw : x0,
        right: side === "left" ? x0 + w : x0 + w + 6 + lw,
      };
    });
    return packLanes(bars, LANE_GAP);
  };

  const income = lay("income");
  const expenses = lay("expense");
  const flows = lay("flow");

  // One-offs: a dot with its label beside it, stacked onto extra lines rather than overlapping.
  const dots = oneOffs
    .map((b) => {
      const text = b.amount ? `${b.name} ${b.amount}` : b.name;
      const ext = labelExtent(x(b.start), labelWidth(text) + 8, width, 8);
      return { b, text, ext };
    })
    .sort((a, c) => a.ext.left - c.ext.left);
  const dotLines = stackLabels(dots.map((d) => d.ext));

  const milestones = plan.milestones
    .filter((m) => m.enabled)
    .map((m) => ({ m, at: tctx.milestoneMonth[m.id] ?? null }))
    .filter(
      (v): v is { m: Plan["milestones"][number]; at: number } =>
        v.at !== null && v.at >= start && v.at <= end,
    )
    .sort((a, b) => a.at - b.at)
    .map((v) => {
      const w = Math.min(MILESTONE_LABEL_MAX, labelWidth(v.m.name || "Untitled")) + 14;
      return { ...v, ext: labelExtent(x(v.at), w, width, 2) };
    });
  const msLines = stackLabels(milestones.map((v) => v.ext));

  const personRowH = 24;

  const retire = plan.milestones.find((m) => m.kind === "retirement" && m.enabled);
  const retireAt = retire ? tctx.milestoneMonth[retire.id] : null;

  const ticks = yearTicks(scale);
  const grid = { width };

  const rowLabel = (content: ReactNode, h: number) => (
    <div
      className="relative z-10 flex shrink-0 items-start bg-surface pt-1 pr-2 text-[11.5px] font-medium text-ink-2"
      style={{ width: LABEL_W, height: h }}
    >
      {content}
    </div>
  );

  const when = (b: { start: number; end: number; once: boolean; open: boolean }) =>
    `${formatMonthIndex(b.start, f.locale)}${b.once ? "" : ` to ${b.open ? "the end of the plan" : formatMonthIndex(b.end - 1, f.locale)}`}`;

  const open =
    (kind: TimelineTarget["kind"], b: DrawnBar) => (e: MouseEvent<HTMLButtonElement>) => {
      if (b.parts.length === 1) return onOpen({ kind, id: b.id });
      const r = e.currentTarget.getBoundingClientRect();
      const month = scale.monthAt(b.x0 + (e.clientX - r.left));
      onOpen({ kind, id: partAt(b.parts, month).id });
    };

  const lane = (
    title: string,
    lanes: DrawnBar[][],
    kind: RowKind,
    empty: string,
    total: number,
  ) => {
    const heights = lanes.map((l) => Math.max(...l.map((b) => b.h)));
    const tops = heights.map(
      (_, i) => 4 + heights.slice(0, i).reduce((a, h) => a + h + LANE_GAP, 0),
    );
    const h =
      Math.max(MAX_BAR, tops.length ? tops[tops.length - 1]! + heights[heights.length - 1]! : 0) +
      6;
    const color = ROW_COLOR[kind];
    return (
      <div className="flex border-t border-border/70">
        {rowLabel(
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-sm" style={{ background: color }} />
            {title}
            <span className="font-normal text-ink-3">{total || ""}</span>
          </span>,
          h,
        )}
        <div className="relative" style={{ ...grid, height: h }}>
          {lanes.length === 0 ? (
            <div className="absolute top-1.5 left-2 text-[11px] text-ink-3">{empty}</div>
          ) : null}
          {lanes.map((l, li) =>
            l.map((b) => {
              const top = tops[li]! + (heights[li]! - b.h) / 2;
              const merged = b.parts.length > 1 ? ` (${b.parts.length} items back to back)` : "";
              return (
                <div key={`${b.kind}-${b.id}-${b.start}`}>
                  <button
                    type="button"
                    data-testid="timeline-bar"
                    data-height={b.h}
                    onClick={open(kind === "expense" ? "expense" : kind, b)}
                    aria-label={`${b.name}: ${when(b)}${b.amount ? `, ${b.amount}` : ""}${b.enabled ? "" : " (off)"}${merged}`}
                    title={`${b.name}${b.amount ? ` · ${b.amount}` : ""}\n${when(b)}${merged}`}
                    className={cn(
                      "group absolute flex items-center overflow-hidden rounded-[5px] px-1.5 text-left text-[11px] font-medium whitespace-nowrap transition-[filter,box-shadow] hover:brightness-95 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-focus",
                      !b.enabled && "opacity-45",
                    )}
                    style={{
                      left: b.x0,
                      width: b.w,
                      top,
                      height: b.h,
                      background: `color-mix(in oklab, ${color} ${b.enabled ? 24 : 10}%, var(--surface))`,
                      boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${color} 55%, transparent)`,
                      borderLeftWidth: 3,
                      borderLeftStyle: b.enabled ? "solid" : "dashed",
                      borderLeftColor: color,
                      color: "var(--ink)",
                    }}
                  >
                    {b.inside ? <span className="truncate">{b.name}</span> : null}
                    {b.inside === "full" && b.amount ? (
                      <span className="num ml-1.5 truncate font-normal text-ink-2">{b.amount}</span>
                    ) : null}
                    {b.open ? (
                      <span aria-hidden className="ml-auto pl-1 text-ink-2">
                        ›
                      </span>
                    ) : null}
                  </button>
                  {b.beside ? (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute text-[11px] font-medium whitespace-nowrap text-ink"
                      style={{
                        top: top + b.h / 2 - 8,
                        lineHeight: "16px",
                        ...(b.beside.flip ? { right: width - b.x0 + 6 } : { left: b.x0 + b.w + 6 }),
                      }}
                    >
                      {b.beside.text}
                    </span>
                  ) : null}
                </div>
              );
            }),
          )}
        </div>
      </div>
    );
  };

  const oneOffRow = () => {
    if (!dots.length) return null;
    const h = dotLines.lines * DOT_LINE + 8;
    return (
      <div className="flex border-t border-border/70">
        {rowLabel(<span>One-offs</span>, h)}
        <div className="relative" style={{ ...grid, height: h }}>
          {dots.map(({ b, text, ext }, k) => {
            const kind = b.kind === "flow" ? "flow" : b.kind;
            const color = ROW_COLOR[b.kind];
            return (
              <button
                key={`${b.kind}-${b.id}-${b.start}`}
                type="button"
                data-testid="timeline-dot"
                data-line={dotLines.line[k]}
                onClick={() => onOpen({ kind, id: b.id })}
                aria-label={`${b.name}: ${when(b)}${b.amount ? `, ${b.amount}` : ""}${b.enabled ? "" : " (off)"}`}
                title={`${text}\n${when(b)}`}
                className={cn(
                  "group absolute flex items-center gap-1.5 rounded px-0.5 text-[11px] font-medium whitespace-nowrap text-ink focus-visible:ring-2 focus-visible:ring-focus",
                  ext.flip && "flex-row-reverse",
                  !b.enabled && "opacity-45",
                )}
                style={{
                  top: 4 + dotLines.line[k]! * DOT_LINE,
                  height: DOT_LINE - 2,
                  ...(ext.flip ? { right: width - x(b.start) - 6 } : { left: x(b.start) - 6 }),
                }}
              >
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full ring-2 ring-surface"
                  style={{ background: color }}
                />
                <span className="group-hover:text-accent">{text}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section
      aria-label="Plan timeline"
      className="rounded-[var(--radius-card)] border border-border bg-surface shadow-card"
    >
      <header className="flex items-center justify-between gap-3 px-4 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="flex items-center gap-1.5 text-[13.5px] font-semibold pointer-coarse:min-h-11"
        >
          {collapsed ? (
            <ChevronRight className="size-4 text-ink-3" />
          ) : (
            <ChevronDown className="size-4 text-ink-3" />
          )}
          Timeline
          <span className="num ml-1 text-[12px] font-normal text-ink-3">
            {Math.floor(start / 12)}–{Math.floor((end - 1) / 12)} · {Math.round((end - start) / 12)}{" "}
            years
          </span>
        </button>
        {!collapsed ? (
          <div className="hidden items-center gap-3 text-[11px] text-ink-3 sm:flex">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-4 rounded-sm bg-accent/15 ring-1 ring-accent/30" /> Retired
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-3 w-px bg-ochre" /> Today
            </span>
            <span>Thicker bar = larger amount</span>
            <span>Click anything to edit</span>
          </div>
        ) : null}
      </header>
      {collapsed ? null : (
        <div className="relative pb-2" style={{ paddingInline: CARD_PAD }}>
          <div className="relative" style={{ width: width + LABEL_W + AXIS_RIGHT }}>
            {/* year grid lines span all rows */}
            {ticks.map((y) => (
              <div
                key={y}
                aria-hidden
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-[var(--chart-grid)]"
                style={{ left: LABEL_W + x(y * 12) }}
              />
            ))}
            {/* retired shading + today line span all rows */}
            {retireAt != null && retireAt < end ? (
              <div
                aria-hidden
                className="pointer-events-none absolute top-0 bottom-0 bg-accent/[0.06]"
                style={{ left: LABEL_W + x(retireAt), width: width - x(retireAt) }}
              />
            ) : null}
            {tctx.start >= start ? (
              <div
                aria-hidden
                className="pointer-events-none absolute top-0 bottom-0 z-[5] w-px bg-ochre"
                style={{ left: LABEL_W + x(tctx.start) + 1 }}
              />
            ) : null}
            {cursor !== null && cursor >= start && cursor <= end ? (
              <div
                aria-hidden
                data-testid="timeline-cursor"
                className="pointer-events-none absolute top-0 bottom-0 z-[6] w-px bg-ink/45"
                style={{ left: LABEL_W + x(cursor) }}
              />
            ) : null}

            {/* axis */}
            <div className="flex">
              {rowLabel(<span className="text-ink-3">Year</span>, 22)}
              <div className="relative" style={{ ...grid, height: 22 }}>
                {ticks.map((y) => (
                  <span
                    key={y}
                    className="num absolute top-1 text-[11px] text-ink-3"
                    style={{
                      left: x(y * 12),
                      transform: `translateX(${edgeShift(x(y * 12), width)})`,
                    }}
                  >
                    {y}
                  </span>
                ))}
              </div>
            </div>

            {/* people */}
            {tctx.people.map((p, pi) => {
              const le = plan.milestones.find(
                (m) => m.kind === "life-expectancy" && m.personId === p.id,
              );
              const leAt = le ? tctx.milestoneMonth[le.id] : null;
              return (
                <div key={p.id} className="flex border-t border-border/70">
                  {rowLabel(
                    <span className="flex min-w-0 items-center gap-1.5">
                      <AppearanceDot
                        appearance={p.appearance}
                        fallbackIndex={pi}
                        fallbackIcon={UserRound}
                        size={16}
                      />
                      <span className="truncate">{p.name}</span>
                    </span>,
                    personRowH,
                  )}
                  <div className="relative" style={{ ...grid, height: personRowH }}>
                    <div
                      className="absolute top-[11px] h-px bg-border-strong"
                      style={{ left: 0, width: leAt != null ? x(leAt) : width }}
                    />
                    {ticks.map((y) => {
                      // After life expectancy the results table leaves the age blank (not alive).
                      if (leAt != null && y * 12 > leAt) return null;
                      const age = timelineYearAge(p.birthMonth, y, { start, end });
                      if (age === null) return null;
                      return (
                        <span
                          key={y}
                          title={`Age reached in ${y}`}
                          className="num absolute top-1 rounded bg-surface px-1 text-[10.5px] text-ink-2"
                          style={{
                            left: x(y * 12),
                            transform: `translateX(${edgeShift(x(y * 12), width, 10)})`,
                          }}
                        >
                          {age}
                        </span>
                      );
                    })}
                    {leAt != null && leAt <= end ? (
                      <span
                        className="absolute top-1 -translate-x-full pr-1 text-[10.5px] text-ink-3"
                        style={{ left: x(leAt) }}
                      >
                        ✝︎
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {/* milestones */}
            <div className="flex border-t border-border/70">
              {rowLabel(<span>Milestones</span>, msLines.lines * MILESTONE_LINE + 8)}
              <div
                className="relative"
                style={{ ...grid, height: msLines.lines * MILESTONE_LINE + 8 }}
              >
                {milestones.map(({ m, at, ext }, k) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid="timeline-milestone"
                    data-line={msLines.line[k]}
                    onClick={() => onOpen({ kind: "milestone", id: m.id })}
                    aria-label={`${m.name}, ${datedByYear(m) ? monthFromIndex(at).slice(0, 4) : formatMonthIndex(at, f.locale)}`}
                    title={`${m.name}\n${datedByYear(m) ? monthFromIndex(at).slice(0, 4) : formatMonthIndex(at, f.locale)}`}
                    className={cn(
                      "group absolute flex items-center gap-1 rounded focus-visible:ring-2 focus-visible:ring-focus",
                      ext.flip && "flex-row-reverse",
                    )}
                    style={{
                      top: 4 + msLines.line[k]! * MILESTONE_LINE,
                      ...(ext.flip ? { right: width - x(at) - 5 } : { left: x(at) - 5 }),
                    }}
                  >
                    <span
                      className="size-2.5 shrink-0 rotate-45 rounded-[2px] ring-2 ring-surface"
                      style={{ background: ROW_COLOR.milestone }}
                    />
                    <span
                      className="truncate rounded bg-surface/90 px-0.5 text-[11px] font-medium text-ink group-hover:text-accent"
                      style={{ maxWidth: MILESTONE_LABEL_MAX }}
                    >
                      {m.name}
                    </span>
                  </button>
                ))}
                {milestones.length === 0 ? (
                  <div className="absolute top-1.5 left-2 flex items-center gap-1 text-[11px] text-ink-3">
                    <Flag className="size-3" /> No milestones in these years
                  </div>
                ) : null}
              </div>
            </div>

            {lane(
              "Income",
              income,
              "income",
              emptyText(plan.income.length, "No income yet"),
              plan.income.length,
            )}
            {lane(
              "Spending",
              expenses,
              "expense",
              emptyText(plan.expenses.length, "No expenses yet"),
              plan.expenses.length,
            )}
            {lane(
              "Saving",
              flows,
              "flow",
              emptyText(plan.flows.length, "No flows yet"),
              plan.flows.length,
            )}
            {oneOffRow()}
          </div>
        </div>
      )}
    </section>
  );
}
