/**
 * The plan editor's chart and timeline: one time axis, the "what did my last edit do?" note, and the
 * remembered time range.
 */
import {
  buildSimulationInput,
  type Plan,
  type ProjectionResult,
  type SimulationInput,
  simulate,
} from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Timeline } from "../src/features/plan-editor/components/timeline";
import {
  chanceChip,
  describeEdit,
  emptyTracker,
  outcomeChips,
  type Shown,
  stepsBetween,
  trackShown,
} from "../src/features/plan-editor/preview/change-note";
import {
  CanvasChart,
  separateMarkLabels,
  useTimeCursor,
  valueAt,
} from "../src/features/plan-editor/preview/plan-canvas";
import {
  gutterFor,
  nearestPoint,
  periodPoints,
  timeScale,
  visibleRange,
  yearTicks,
} from "../src/features/plan-editor/preview/time-axis";
import type { HistoryEntry } from "../src/features/plan-editor/state/doc-store";
import { EngineNotes } from "../src/features/plan-editor/preview/preview-panel";
import { usePreview } from "../src/features/plan-editor/preview/use-live-projection";
import { timeContext } from "../src/features/plan-editor/state/resolve";

vi.mock("../src/components/charts/echarts", () => ({ Chart: () => null }));

const mutate = vi.fn();
let stored: Record<string, unknown> = {};
vi.mock("../src/lib/preferences", () => ({
  usePreferences: () => ({ prefs: stored, isLoading: false }),
  useUpdatePreferences: () => ({ mutate }),
}));

afterEach(() => {
  cleanup();
  mutate.mockReset();
  stored = {};
  useTimeCursor.setState({ month: null, periodEnd: null });
});

const doc = createSampleDocument();
const plan = doc.plans.find((p) => p.isMain)!;

function run(p: Plan): { result: ProjectionResult; input: SimulationInput } {
  const d = { ...doc, plans: doc.plans.map((x) => (x.id === p.id ? p : x)) };
  const input = buildSimulationInput(d, p.id);
  return { input, result: simulate({ ...input, options: { ...input.options, strict: false } }) };
}

const withSpending = (p: Plan, value: number): Plan => ({
  ...p,
  expenses: p.expenses.map((e, i) => (i === 0 ? { ...e, amount: { ...e.amount, value } } : e)),
});

describe("one time axis for the chart and the timeline", () => {
  it("shows the next 5, 10 or 15 years, or the whole plan", () => {
    expect(visibleRange(24300, 24300 + 720, "next-15")).toEqual({ start: 24300, end: 24480 });
    expect(visibleRange(24300, 24300 + 720, "whole")).toEqual({ start: 24300, end: 25020 });
    expect(visibleRange(24300, 24300 + 720, "next-5")).toEqual({ start: 24300, end: 24360 });
    expect(visibleRange(24300, 24300 + 720, "next-10")).toEqual({ start: 24300, end: 24420 });
    // A plan shorter than 15 years shows all of it.
    expect(visibleRange(24300, 24300 + 60, "next-15")).toEqual({ start: 24300, end: 24360 });
  });

  it("maps months to pixels and back across the plot", () => {
    const s = timeScale({ start: 24300, end: 24480 }, 1000);
    expect(s.gutter).toBe(gutterFor(1000));
    expect(s.x(24300)).toBe(0);
    expect(s.x(24480)).toBeCloseTo(s.width);
    expect(s.monthAt(s.x(24390))).toBeCloseTo(24390);
    // Clamped: items before or after the range stop at the edges.
    expect(s.x(20000)).toBe(0);
    expect(s.x(30000)).toBeCloseTo(s.width);
  });

  it("uses a narrower gutter on phones and keeps year labels apart", () => {
    expect(gutterFor(375)).toBeLessThan(gutterFor(1000));
    const phone = timeScale(visibleRange(24300, 25020, "whole"), 375);
    const ticks = yearTicks(phone);
    for (let i = 1; i < ticks.length; i++)
      expect(phone.x(ticks[i]! * 12) - phone.x(ticks[i - 1]! * 12)).toBeGreaterThanOrEqual(44);
  });

  it("plots only open, withdrawable cash and keeps liquid and total wealth separate", () => {
    const { result } = run(plan);
    const p = result.periods[0]!;
    const cash = {
      ...p.accounts[0]!,
      category: "cash" as const,
      open: true,
      withdrawable: true,
      closing: 1200,
    };
    p.accounts = [cash, { ...cash, withdrawable: false }, { ...cash, open: false }];
    p.priceIndex = 1.2;
    expect(periodPoints(result, "real")[0]?.openingCash).toBe(cash.opening * 3);
    expect(periodPoints(result, "real", "withdrawableCash")[0]?.value).toBeCloseTo(1000);
    expect(periodPoints(result, "nominal", "liquidNetWorth")[0]?.value).toBe(
      p.totals.liquidNetWorth,
    );
    expect(periodPoints(result, "nominal")[0]?.value).toBe(p.totals.netWorth);
  });

  it("places each year's balance at the end of that year", () => {
    const { result } = run(plan);
    const pts = periodPoints(result, "real");
    const full = pts.find((p) => result.periods[p.index]!.months === 12)!;
    expect(full.month).toBe((full.year + 1) * 12);
    expect(nearestPoint(pts, full.month + 2)).toBe(full);
    expect(valueAt(pts, full.month)).toBeCloseTo(full.value);
  });

  it.each([
    ["December", 1],
    ["January", 12],
  ] as const)(
    "aligns both cursors with a %s milestone while keeping the year-end selection",
    (_, offset) => {
      const { result } = run(plan);
      const tctx = timeContext(doc, plan, result);
      const scale = timeScale(visibleRange(tctx.start, tctx.end, "next-5"), 984);
      const point = periodPoints(result, "real")[2]!;
      const eventMonth = point.month - offset;
      const milestone = plan.milestones.find((m) => m.enabled)!;
      tctx.milestoneMonth[milestone.id] = eventMonth;
      const onPick = vi.fn();
      const { getByRole, getByTestId } = render(
        <QueryClientProvider client={new QueryClient()}>
          <CanvasChart
            plan={plan}
            tctx={tctx}
            scale={scale}
            result={result}
            change={null}
            basis="real"
            height={200}
            onPick={onPick}
          />
          <Timeline
            plan={plan}
            tctx={tctx}
            scale={scale}
            fx={{ base: doc.household.currency, rates: [] }}
            showFlowOrder={false}
            onOpen={() => {}}
            collapsed={false}
            onToggle={() => {}}
          />
        </QueryClientProvider>,
      );
      const slider = getByRole("slider");
      const expectLines = (month: number) => {
        const left = scale.gutter + scale.x(month);
        expect(parseFloat(getByTestId("timeline-cursor").style.left)).toBeCloseTo(left);
        expect(parseFloat(getByTestId("chart-cursor").style.left)).toBeCloseTo(left);
      };
      const clientX = scale.x(eventMonth) + 2;
      fireEvent.pointerMove(slider, { clientX });
      expectLines(eventMonth);
      expect(slider.getAttribute("aria-valuetext")).toMatch(
        /total net worth.*liquid net worth.*withdrawable cash/i,
      );
      expect(slider.getAttribute("aria-valuetext")).toMatch(/ages? at/i);
      expect(slider.getAttribute("aria-valuetext")).toContain(`End of ${point.year}`);
      expect(slider.getAttribute("aria-valuetext")).toContain(milestone.name);
      fireEvent.click(slider, { clientX });
      expect(onPick).toHaveBeenCalledWith(point.index);
      fireEvent.keyDown(slider, { key: "ArrowRight" });
      expectLines(point.month + 12);
      fireEvent.pointerMove(slider, { clientX: scale.x(point.month) });
      expectLines(point.month);
      fireEvent.keyDown(slider, { key: "ArrowLeft" });
      expectLines(point.month - 12);
      expect(slider.getAttribute("aria-valuetext")).not.toContain(milestone.name);
      fireEvent.keyDown(slider, { key: "Enter" });
      expect(onPick).toHaveBeenLastCalledWith(point.index - 1);
    },
  );

  it("draws the chart's year line through the timeline at the same x", () => {
    const { result } = run(plan);
    const tctx = timeContext(doc, plan, result);
    const scale = timeScale(visibleRange(tctx.start, tctx.end, "next-15"), 1000);
    const month = tctx.start + 60;
    render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(Timeline, {
          plan,
          tctx,
          scale,
          fx: { base: doc.household.currency, rates: [] },
          showFlowOrder: false,
          onOpen: () => {},
          collapsed: false,
          onToggle: () => {},
        }),
      ) as ReactNode as never,
    );
    act(() => useTimeCursor.setState({ month }));
    const line = document.querySelector<HTMLElement>("[data-testid=timeline-cursor]")!;
    expect(parseFloat(line.style.left)).toBeCloseTo(scale.gutter + scale.x(month));
  });
});

describe("naming the last edit", () => {
  const fmt = {
    moneyIn: (v: number, c: string) => `${c} ${v.toLocaleString("en-US")}`,
    currency: "USD",
  };

  it("names the item and its old and new amount", () => {
    const after = withSpending(plan, 4500);
    const d = describeEdit(plan, after, fmt);
    expect(d.subject).toBe(plan.expenses[0]!.name);
    expect(d.from).toMatch(/5,200/);
    expect(d.to).toMatch(/4,500/);
  });

  it("names added and removed items", () => {
    const removed = { ...plan, expenses: plan.expenses.slice(1) };
    expect(describeEdit(plan, removed, fmt).subject).toBe(`Removed ${plan.expenses[0]!.name}`);
    expect(describeEdit(removed, plan, fmt).subject).toBe(`Added ${plan.expenses[0]!.name}`);
  });

  it("names a moved end date", () => {
    const e = plan.income[0]!;
    const after = {
      ...plan,
      income: plan.income.map((x, i) =>
        i === 0
          ? {
              ...x,
              range: {
                ...x.range,
                end: { kind: "date" as const, date: "2033-01", offsetMonths: 0 },
              },
            }
          : x,
      ),
    };
    const d = describeEdit(plan, after, {
      ...fmt,
      resolve: (r) => (r.kind === "date" ? Number(r.date.slice(0, 4)) * 12 : 2041 * 12),
      month: (m) => String(Math.floor(m / 12)),
    });
    expect(d.subject).toBe(e.name);
    expect(d.from).toBe("ends 2041");
    expect(d.to).toBe("2033");
  });

  it("falls back to 'your last change' when several things moved", () => {
    const after = { ...withSpending(plan, 1), income: plan.income.slice(1) };
    expect(describeEdit(plan, after, fmt).subject).toBeNull();
  });
});

describe("what moved", () => {
  const money = (v: number) => `$${Math.round(v / 1000)}K`;

  it("shows only the outcomes whose displayed value changed", () => {
    const a = run(plan).result;
    expect(outcomeChips(a, a, "real", money)).toEqual([]);
    const b = run(withSpending(plan, 3000)).result;
    const chips = outcomeChips(a, b, "real", money);
    expect(chips.map((c) => c.id)).toContain("left-at-end");
    for (const c of chips) expect(c.from).not.toBe(c.to);
  });

  it("shows chance of success only when both sides are known and it moved", () => {
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    expect(chanceChip(0.88, undefined, pct)).toBeNull();
    expect(chanceChip(0.881, 0.879, pct)).toBeNull();
    expect(chanceChip(0.88, 0.93, pct)).toMatchObject({ from: "88%", to: "93%" });
  });
});

describe("following edits for the note", () => {
  const entry = (before: unknown, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
    entity: `plan:${plan.id}`,
    before,
    after: {},
    label: "Edit amount",
    t: 0,
    ...extra,
  });
  const base = run(plan);
  const shown = (p: Plan, past: HistoryEntry[], future: HistoryEntry[] = []): Shown => {
    const r = p === plan ? base : run(p);
    return { ...r, plan: p, past, future };
  };

  it("starts a note when an edit moves the projection, keeping the projection from before", () => {
    const t0 = trackShown(emptyTracker(), shown(plan, []));
    expect(t0.change).toBeNull();
    const e1 = entry(plan);
    const t1 = trackShown(t0, shown(withSpending(plan, 4500), [e1]));
    expect(t1.change?.before.result).toBe(base.result);
    expect(t1.change?.steps).toBe(1);
  });

  it("keeps the same 'before' while one field is still being typed into", () => {
    const e1 = entry(plan);
    let t = trackShown(emptyTracker(), shown(plan, []));
    t = trackShown(t, shown(withSpending(plan, 45), [e1]));
    const id = t.change!.id;
    // Coalesced: the top history entry is replaced, its `before` kept.
    t = trackShown(t, shown(withSpending(plan, 4500), [{ ...e1, t: 1 }]));
    expect(t.change?.id).toBe(id);
    expect(t.change?.before.result).toBe(base.result);
  });

  it("clears the note on undo and when the projection goes back to where it was", () => {
    const e1 = entry(plan);
    let t = trackShown(emptyTracker(), shown(plan, []));
    t = trackShown(t, shown(withSpending(plan, 4500), [e1]));
    expect(trackShown(t, shown(plan, [], [e1])).change).toBeNull();
    // Typed back to the original value in the same step.
    expect(trackShown(t, shown(plan, [{ ...e1, t: 2 }])).change).toBeNull();
  });

  it("does not note an edit that leaves the projection unchanged", () => {
    const renamed = { ...plan, name: "Renamed" };
    let t = trackShown(emptyTracker(), shown(plan, []));
    t = trackShown(t, { ...base, plan: renamed, past: [entry(plan)], future: [] });
    expect(t.change).toBeNull();
  });

  it("counts a grouped edit as one undo step", () => {
    const a = entry(1, { group: 7 });
    const b = entry(2, { group: 7 });
    const c = entry(3);
    expect(stepsBetween([], [a, b, c])).toBe(2);
    expect(stepsBetween([c], [a])).toBeNull();
  });
});

describe("the remembered time range and chart", () => {
  it("defaults to the next 15 years, shown, and saves changes as preferences", async () => {
    const { usePlanCanvasPrefs } = await import("../src/features/plan-editor/preview/plan-canvas");
    const { result } = renderHook(() => usePlanCanvasPrefs());
    expect(result.current.range).toBe("next-15");
    expect(result.current.collapsed).toBe(false);
    result.current.setRange("whole");
    expect(mutate).toHaveBeenCalledWith({ planTimeRange: "whole" });
    result.current.setCollapsed(true);
    expect(mutate).toHaveBeenCalledWith({ planChart: "collapsed" });
  });

  it("reads what the person chose before", async () => {
    stored = { planTimeRange: "whole", planChart: "collapsed" };
    const { usePlanCanvasPrefs } = await import("../src/features/plan-editor/preview/plan-canvas");
    const { result } = renderHook(() => usePlanCanvasPrefs());
    expect(result.current.range).toBe("whole");
    expect(result.current.collapsed).toBe(true);
  });
});

describe("milestone names on the line", () => {
  const mark = (id: string, name: string, month: number, label = true) => ({
    id,
    name,
    month,
    value: 1,
    label,
  });
  const x = (month: number) => month * 2;

  it("gives a couple retiring in the same month one shared name", () => {
    const out = separateMarkLabels(
      [mark("a", "Sam's Retirement", 96), mark("b", "Alex's Retirement", 96)],
      x,
    );
    expect(out.filter((m) => m.label).map((m) => m.name)).toEqual(["Retirement"]);
    expect(out).toHaveLength(2);
  });

  it("drops the later name when two would run into each other, and keeps both when there is room", () => {
    const close = separateMarkLabels(
      [mark("a", "Sam's Retirement", 96), mark("b", "Alex's Retirement", 100)],
      x,
    );
    expect(close.map((m) => m.label)).toEqual([true, false]);
    expect(close[0]!.name).toBe("Sam's Retirement");

    const apart = separateMarkLabels(
      [mark("a", "Sam's Retirement", 96), mark("b", "Alex's Retirement", 300)],
      x,
    );
    expect(apart.map((m) => m.label)).toEqual([true, true]);
  });

  it("leaves unlabelled marks alone", () => {
    const out = separateMarkLabels(
      [mark("a", "Mortgage paid off", 96, false), mark("b", "Sam's Retirement", 96)],
      x,
    );
    expect(out.map((m) => [m.name, m.label])).toEqual([
      ["Mortgage paid off", false],
      ["Sam's Retirement", true],
    ]);
  });
});

describe("engine notes under the timeline", () => {
  it("take no row when there is nothing to say, and never repeat the header's Results link", () => {
    const { result } = run(plan);
    usePreview.setState({ result: { ...result, warnings: [] } });
    const notes = () =>
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(EngineNotes, { plan }),
      );
    const empty = render(notes());
    expect(empty.container.innerHTML).toBe("");
    cleanup();
    usePreview.setState({
      result: { ...result, warnings: [{ code: "NOTE", message: "A note from the engine" }] },
    } as never);
    const noted = render(notes());
    expect(noted.getByText(/1 note from the engine/)).toBeTruthy();
    expect(noted.queryByText(/Full results/)).toBeNull();
    usePreview.setState({ result: null });
  });
});
