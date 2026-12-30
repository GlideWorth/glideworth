/**
 * The plan timeline's layout: bar thickness, one-offs, label collisions, merged back-to-back items,
 * the saving order numbers and mixed-currency labels.
 */
import { buildSimulationInput, type Plan, simulate } from "@glideworth/core";
import {
  createSampleDocument,
  createUaeSampleDocument,
  createUkSampleDocument,
} from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Timeline } from "../src/features/plan-editor/components/timeline";
import {
  barThickness,
  besideSide,
  isOneOff,
  MAX_BAR,
  MIN_BAR,
  mergeAdjacent,
  packLanes,
  partAt,
  UNKNOWN_BAR,
} from "../src/features/plan-editor/components/timeline-layout";
import { labelExtent, stackLabels } from "../src/components/charts/label-layout";
import { timeScale, visibleRange } from "../src/features/plan-editor/preview/time-axis";
import { timeContext } from "../src/features/plan-editor/state/resolve";

afterEach(cleanup);

describe("bar thickness", () => {
  it("follows the yearly amount within the row, between a readable minimum and a maximum", () => {
    expect(barThickness(100_000, 100_000)).toBe(MAX_BAR);
    expect(barThickness(50_000, 100_000)).toBe(Math.round((MIN_BAR + MAX_BAR) / 2));
    // One very large and one very small item: the small one keeps the minimum, not a hairline.
    expect(barThickness(12, 5_000_000)).toBe(MIN_BAR);
    expect(barThickness(null, 100_000)).toBe(UNKNOWN_BAR);
    expect(barThickness(0, 100_000)).toBe(UNKNOWN_BAR);
  });
});

describe("one-offs", () => {
  it("are single payments and anything a year or shorter", () => {
    expect(isOneOff(100, 101, true)).toBe(true);
    expect(isOneOff(100, 112, false)).toBe(true);
    expect(isOneOff(100, 113, false)).toBe(false);
  });
});

describe("labels never overlap", () => {
  it("stacks labels that would touch onto a second line", () => {
    const { line, lines } = stackLabels([
      { left: 0, right: 100 },
      { left: 50, right: 150 },
      { left: 160, right: 200 },
    ]);
    expect(line).toEqual([0, 1, 0]);
    expect(lines).toBe(2);
  });

  it("puts a label left of its marker near the right edge, never into the row-label gutter", () => {
    expect(labelExtent(580, 100, 600)).toMatchObject({ flip: true, right: 580 });
    expect(labelExtent(20, 100, 600)).toMatchObject({ flip: false, left: 20 });
    // No room on either side: stays right of the marker (left of 0 would cover the row label).
    expect(labelExtent(30, 200, 100).left).toBeGreaterThanOrEqual(0);
  });

  it("puts a short bar's label on the side with room, or inside it when neither has", () => {
    expect(besideSide(10, 20, 100, 600)).toBe("right");
    expect(besideSide(450, 120, 100, 600)).toBe("left");
    expect(besideSide(40, 300, 100, 360)).toBeNull();
  });

  it("packs bars by their visual extent, label included", () => {
    const lanes = packLanes([
      { id: "a", left: 0, right: 120 },
      { id: "b", left: 100, right: 200 },
      { id: "c", left: 130, right: 160 },
    ]);
    expect(lanes.map((l) => l.map((b) => b.id))).toEqual([["a", "c"], ["b"]]);
  });
});

describe("identical back-to-back items", () => {
  const item = (id: string, start: number, end: number, key = "k") => ({
    id,
    start,
    end,
    key,
    once: false,
    open: false,
  });

  it("are drawn as one bar that still opens the part under the pointer", () => {
    const [bar, ...rest] = mergeAdjacent([item("a", 0, 24), item("b", 24, 48), item("c", 60, 70)]);
    expect(rest).toHaveLength(1);
    expect(bar).toMatchObject({ start: 0, end: 48 });
    expect(bar!.parts.map((p) => p.id)).toEqual(["a", "b"]);
    expect(partAt(bar!.parts, 30).id).toBe("b");
    expect(partAt(bar!.parts, 5).id).toBe("a");
  });

  it("are left alone when the name or amount differs, or when they overlap", () => {
    expect(mergeAdjacent([item("a", 0, 24), item("b", 24, 48, "other")])).toHaveLength(2);
    expect(mergeAdjacent([item("a", 0, 24), item("b", 12, 48)])).toHaveLength(2);
  });
});

function renderTimeline(
  doc: ReturnType<typeof createSampleDocument>,
  opts: { plan?: Plan; showFlowOrder?: boolean; width?: number } = {},
) {
  const plan = opts.plan ?? doc.plans.find((p) => p.isMain)!;
  const d = { ...doc, plans: doc.plans.map((p) => (p.id === plan.id ? plan : p)) };
  const input = buildSimulationInput(d, plan.id);
  const result = simulate({ ...input, options: { ...input.options, strict: false } });
  const tctx = timeContext(d, plan, result);
  const scale = timeScale(visibleRange(tctx.start, tctx.end, "whole"), opts.width ?? 1200);
  const onOpen = vi.fn();
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(Timeline, {
        plan,
        tctx,
        scale,
        fx: { base: doc.household.currency, rates: doc.finances.fxRates ?? [] },
        showFlowOrder: opts.showFlowOrder ?? false,
        onOpen,
        collapsed: false,
        onToggle: () => {},
      }),
    ),
  );
  return { plan, onOpen };
}

describe("the timeline with the sample households", () => {
  it.each([
    ["US", createSampleDocument],
    ["UK", createUkSampleDocument],
    ["UAE", createUaeSampleDocument],
  ])(
    "%s: every bar is at least the minimum thickness and milestone labels never overlap",
    (_, make) => {
      renderTimeline(make());
      for (const b of screen.queryAllByTestId("timeline-bar"))
        expect(Number(b.dataset.height)).toBeGreaterThanOrEqual(MIN_BAR);
      // Milestone and one-off labels sharing a line never overlap: their markers are further apart
      // than the shorter label is wide.
      for (const id of ["timeline-milestone", "timeline-dot"]) {
        const els = screen.queryAllByTestId(id);
        const lines = new Set(els.map((e) => e.dataset.line));
        for (const l of lines) {
          const xs = els
            .filter((e) => e.dataset.line === l && e.style.left)
            .map((e) => ({ x: parseFloat(e.style.left), w: e.textContent!.length * 11 * 0.56 }))
            .sort((a, b) => a.x - b.x);
          for (let k = 1; k < xs.length; k++)
            expect(xs[k]!.x - xs[k - 1]!.x).toBeGreaterThanOrEqual(Math.min(xs[k - 1]!.w, 150));
        }
      }
    },
  );

  it("puts milestones in the same month on separate lines", () => {
    const doc = createSampleDocument();
    const plan = doc.plans.find((p) => p.isMain)!;
    const input = buildSimulationInput(doc, plan.id);
    const result = simulate({ ...input, options: { ...input.options, strict: false } });
    const tctx = timeContext(doc, plan, result);
    const at = tctx.start + 120;
    for (const m of plan.milestones) tctx.milestoneMonth[m.id] = at;
    render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(Timeline, {
          plan,
          tctx,
          scale: timeScale(visibleRange(tctx.start, tctx.end, "whole"), 1200),
          fx: { base: doc.household.currency, rates: [] },
          showFlowOrder: false,
          onOpen: () => {},
          collapsed: false,
          onToggle: () => {},
        }),
      ),
    );
    const lines = screen.getAllByTestId("timeline-milestone").map((m) => m.dataset.line);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it("draws the bigger of two items in a row thicker", () => {
    const doc = createSampleDocument();
    const base = doc.plans.find((p) => p.isMain)!;
    const plan: Plan = {
      ...base,
      expenses: base.expenses.map((e, i) =>
        i === 0
          ? { ...e, name: "Huge", amount: { ...e.amount, value: 5_000_000 }, frequency: "yearly" }
          : i === 1
            ? { ...e, name: "Tiny", amount: { ...e.amount, value: 1 }, frequency: "yearly" }
            : e,
      ),
    };
    renderTimeline(doc, { plan });
    const h = (name: string) =>
      Number(
        screen
          .getAllByTestId("timeline-bar")
          .find((b) => b.getAttribute("aria-label")!.startsWith(`${name}:`))!.dataset.height,
      );
    expect(h("Huge")).toBe(MAX_BAR);
    expect(h("Tiny")).toBe(MIN_BAR);
  });

  it.each(["once", "monthly"] as const)(
    "draws ten annual receipts for %s and opens the same event",
    (frequency) => {
      const doc = createSampleDocument();
      const plan = doc.plans.find((p) => p.isMain)!;
      const e = plan.income[0]!;
      const date = (date: string) => ({ kind: "date" as const, date, offsetMonths: 0 });
      Object.assign(e, {
        name: "Receipts",
        frequency,
        amount: { value: 1200, basis: "nominal" },
        change: { kind: "none" },
        range: { start: date("2027-01"), end: date("2027-02"), endInclusive: false },
        recurrence: {
          yearsBetween: frequency === "once" ? 1 : 11 / 12,
          scalingRate: 0,
          until: date("2037-01"),
          keepLast: false,
        },
      });
      const { onOpen } = renderTimeline(doc);
      const dots = screen
        .getAllByTestId("timeline-dot")
        .filter((d) => d.textContent?.includes("Receipts"));
      expect(dots).toHaveLength(10);
      expect(dots[9]!.getAttribute("aria-label")).toContain("2036");
      expect(dots[0]!.textContent).not.toContain("/mo");
      fireEvent.click(dots[9]!);
      expect(onOpen).toHaveBeenCalledWith({ kind: "income", id: e.id });
    },
  );

  it("shows one-off items as labelled dots that open their form", () => {
    const { plan, onOpen } = renderTimeline(createSampleDocument());
    const once = plan.expenses.find((e) => e.frequency === "once")!;
    const dot = screen
      .getAllByTestId("timeline-dot")
      .find((d) => d.textContent!.includes(once.name))!;
    expect(dot).toBeTruthy();
    fireEvent.click(dot);
    expect(onOpen).toHaveBeenCalledWith({ kind: "expense", id: once.id });
  });

  it("shows the saving order numbers only while the order is being edited", () => {
    const labels = () =>
      screen
        .getAllByTestId("timeline-bar")
        .map((b) => b.getAttribute("aria-label"))
        .join("\n");
    renderTimeline(createSampleDocument());
    expect(labels()).not.toMatch(/#1\b/);
    cleanup();
    renderTimeline(createSampleDocument(), { showFlowOrder: true });
    expect(labels()).toMatch(/#1\b/);
  });

  it("names every currency by its code in a plan with more than one", () => {
    renderTimeline(createUaeSampleDocument());
    const labels = screen.getAllByTestId("timeline-bar").map((b) => b.getAttribute("aria-label")!);
    expect(labels.some((l) => /AED\s/.test(l))).toBe(true);
    expect(labels.some((l) => /GBP\s/.test(l))).toBe(true);
    expect(labels.some((l) => l.includes("£"))).toBe(false);
  });
});
