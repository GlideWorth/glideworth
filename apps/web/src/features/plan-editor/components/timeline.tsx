/**
 * The plan timeline: years along the top, each person's age beneath, then milestones, income,
 * spending and saving as bars. Every item is a button that opens its editor. Bars are packed into
 * lanes so nothing overlaps; the retired period is shaded; "now" is marked. It shares its time scale
 * (gutter and month-to-pixel mapping) with the chart above it, and draws the chart's year cursor.
 */
import type { Plan } from "@glideworth/core";
import { ChevronDown, ChevronRight, Flag, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { AppearanceDot, appearanceColor } from "../../../components/ui/appearance-picker";
import { cn } from "../../../lib/cn";
import { useFormat } from "../../../lib/workspace";
import { timelineYearAge } from "../state/finance-math";
import { amountUnit } from "../state/labels";
import { formatMonthIndex, resolveRef, type TimeContext } from "../state/resolve";
import { annual, eventFigureRejected } from "../sections/events";
import { useTimeCursor } from "../preview/plan-canvas";
import { AXIS_RIGHT, CARD_PAD, type TimeScale, yearTicks } from "../preview/time-axis";

export type TimelineTarget = { kind: "income" | "expense" | "milestone" | "flow"; id: string };

interface Bar {
  id: string;
  name: string;
  start: number;
  end: number;
  open: boolean;
  once: boolean;
  enabled: boolean;
  color: string;
  label: string;
}

const ROW_H = 22;

function pack(bars: Bar[]): Bar[][] {
  const lanes: Bar[][] = [];
  for (const b of [...bars].sort((a, c) => a.start - c.start || c.end - a.end)) {
    const lane = lanes.find((l) => l[l.length - 1]!.end + 2 <= b.start);
    if (lane) lane.push(b);
    else lanes.push([b]);
  }
  return lanes;
}

/** What an empty row says: nothing at all, or nothing in the years shown. */
/** Centre a label on its tick, but keep it inside the plot at either end. */
export function edgeShift(px: number, width: number): string {
  return px < 16 ? "0" : px > width - 16 ? "-100%" : "-50%";
}

function emptyText(count: number, none: string): string {
  return count ? "Nothing in these years" : none;
}

export function Timeline({
  plan,
  tctx,
  scale,
  onOpen,
  collapsed,
  onToggle,
}: {
  plan: Plan;
  tctx: TimeContext;
  scale: TimeScale;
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

  const amountLabel = (
    e: Plan["income"][number] | Plan["expenses"][number],
    kind: "income" | "expense",
  ) => {
    if (eventFigureRejected(kind, e)) return "Invalid";
    const yr = annual(e, plan.income);
    if (e.type === "bonus" && "percentOfSalary" in e && e.percentOfSalary && yr !== null)
      return `≈ ${f.money(yr, true)}/yr`;
    return `${f.moneyIn(e.amount.value, e.currency ?? f.currency, true)}${amountUnit(e)}`;
  };

  const toBars = (
    items: (Plan["income"][number] | Plan["expenses"][number])[],
    base: number,
    kind: "income" | "expense",
  ): Bar[] =>
    items.flatMap((e, i) => {
      const s = resolveRef(e.range.start, tctx);
      if (s === null) return [];
      const once = e.frequency === "once";
      const en = once ? s + 1 : resolveRef(e.range.end, tctx);
      return [
        {
          id: e.id,
          name: e.name,
          start: s,
          end: en === null ? planEnd : en,
          open: en === null,
          once,
          enabled: e.enabled,
          color: appearanceColor(e.appearance?.color, base + i),
          label: amountLabel(e, kind),
        },
      ];
    });

  const income = pack(toBars(plan.income, 0, "income").filter(inView));
  const expenses = pack(toBars(plan.expenses, 3, "expense").filter(inView));
  const flows = pack(
    plan.flows
      .flatMap((fl, i) => {
        const s = resolveRef(fl.range.start, tctx);
        if (s === null) return [];
        const en = resolveRef(fl.range.end, tctx);
        return [
          {
            id: fl.id,
            name: fl.name,
            start: s,
            end: en ?? planEnd,
            open: en === null,
            once: false,
            enabled: fl.enabled,
            color: `var(--chart-${(i % 4) + 2})`,
            label: `#${i + 1}`,
          },
        ];
      })
      .filter(inView),
  );
  const milestones = plan.milestones
    .filter((m) => m.enabled)
    .map((m, i) => ({ m, at: tctx.milestoneMonth[m.id] ?? null, i }))
    .filter(
      (x): x is { m: Plan["milestones"][number]; at: number; i: number } =>
        x.at !== null && x.at >= start && x.at <= end,
    )
    .sort((a, b) => a.at - b.at);
  // Alternate milestone labels over two rows when close together.
  const msRows: number[] = [];
  milestones.forEach((ms, k) => {
    const prev = milestones[k - 1];
    msRows.push(prev && x(ms.at) - x(prev.at) < 110 ? 1 - (msRows[k - 1] ?? 0) : 0);
  });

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

  const lane = (
    title: string,
    lanes: Bar[][],
    kind: TimelineTarget["kind"],
    empty: string,
    total: number,
  ) => {
    const h = Math.max(1, lanes.length) * (ROW_H + 4) + 6;
    return (
      <div className="flex border-t border-border/70">
        {rowLabel(
          <span>
            {title}
            <span className="ml-1 font-normal text-ink-3">{total || ""}</span>
          </span>,
          h,
        )}
        <div className="relative" style={{ ...grid, height: h }}>
          {lanes.length === 0 ? (
            <div className="absolute top-1.5 left-2 text-[11px] text-ink-3">{empty}</div>
          ) : null}
          {lanes.map((l, li) =>
            l.map((b) => {
              const left = x(b.start);
              const w = Math.max(b.once ? 10 : 6, x(b.end) - left);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onOpen({ kind, id: b.id })}
                  aria-label={`${b.name}: ${formatMonthIndex(b.start, f.locale)}${b.once ? "" : ` to ${b.open ? "never" : formatMonthIndex(b.end, f.locale)}`}, ${b.label}${b.enabled ? "" : " (off)"}`}
                  title={`${b.name} · ${b.label}\n${formatMonthIndex(b.start, f.locale)}${b.once ? "" : ` → ${b.open ? "…" : formatMonthIndex(b.end, f.locale)}`}`}
                  className={cn(
                    "group absolute flex items-center overflow-hidden rounded-[5px] px-1.5 text-left text-[11px] font-medium whitespace-nowrap transition-[filter,box-shadow] hover:brightness-95 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-focus",
                    !b.enabled && "opacity-45",
                    b.once && "justify-center rounded-full px-0",
                  )}
                  style={{
                    left,
                    width: w,
                    top: 4 + li * (ROW_H + 4),
                    height: ROW_H,
                    background: `color-mix(in oklab, ${b.color} ${b.enabled ? 22 : 10}%, var(--surface))`,
                    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${b.color} 55%, transparent)`,
                    borderLeftWidth: b.once ? 0 : 3,
                    borderLeftStyle: b.enabled ? "solid" : "dashed",
                    borderLeftColor: b.color,
                    color: "var(--ink)",
                  }}
                >
                  {b.once ? (
                    <span className="size-1.5 rounded-full" style={{ background: b.color }} />
                  ) : w > 60 ? (
                    <span className="truncate">{b.name}</span>
                  ) : null}
                  {!b.once && w > 150 ? (
                    <span className="num ml-1.5 truncate font-normal text-ink-2">{b.label}</span>
                  ) : null}
                  {b.open && !b.once ? (
                    <span aria-hidden className="ml-auto pl-1 text-ink-2">
                      ›
                    </span>
                  ) : null}
                </button>
              );
            }),
          )}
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
                            transform: `translateX(${edgeShift(x(y * 12), width)})`,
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
              {rowLabel(<span>Milestones</span>, 44)}
              <div className="relative" style={{ ...grid, height: 44 }}>
                {milestones.map(({ m, at, i }, k) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onOpen({ kind: "milestone", id: m.id })}
                    aria-label={`${m.name}, ${formatMonthIndex(at, f.locale)}`}
                    className={cn(
                      "group absolute flex items-center gap-1 rounded focus-visible:ring-2 focus-visible:ring-focus",
                      x(at) > width - 150 && "flex-row-reverse",
                    )}
                    style={{
                      left: x(at),
                      top: 4 + msRows[k]! * 19,
                      transform:
                        x(at) > width - 150 ? "translateX(calc(-100% + 5px))" : "translateX(-5px)",
                    }}
                  >
                    <span
                      className="size-2.5 rotate-45 rounded-[2px] ring-2 ring-surface"
                      style={{ background: appearanceColor(m.appearance?.color, i + 2) }}
                    />
                    <span className="max-w-[140px] truncate rounded bg-surface/90 px-0.5 text-[11px] font-medium text-ink group-hover:text-accent">
                      {m.name}
                    </span>
                  </button>
                ))}
                {milestones.length === 0 ? (
                  <div className="absolute top-3 left-2 flex items-center gap-1 text-[11px] text-ink-3">
                    <Flag className="size-3" /> No milestones resolve in range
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
          </div>
        </div>
      )}
    </section>
  );
}
