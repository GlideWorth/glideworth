/**
 * Regression tests for the planner QA findings left open on launch day
 * (docs/launch/qa-planner.md, bugs 14, 15, 16 and 18).
 */
import { buildSimulationInput, simulate } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { importProjectionLab } from "@glideworth/importers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSyntheticExport } from "../../../packages/importers/test/fixtures/projectionlab-synthetic";
import { Chart } from "../src/components/charts/echarts";
import { buildSankey } from "../src/features/cashflow/sankey";
import { TrialExplorer } from "../src/features/chance/chance-page";
import { planItems, scoreCommand } from "../src/features/plan-editor/components/command-palette";
import { SECTION_OF_ITEM } from "../src/features/plan-editor/state/intent";
import { buildEntityIndex } from "../src/features/results/model";

const resize = vi.fn();
const refreshImmediately = vi.fn();
vi.mock("../src/components/charts/echarts-runtime", () => ({
  init: () => ({
    resize,
    getZr: () => ({ refreshImmediately }),
    setOption: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    dispose: vi.fn(),
  }),
}));

// Unmount after each test (no Vitest globals, so Testing Library does not do it by itself): a tree left
// mounted keeps reacting to async work, and if that work lands after the file's jsdom is torn down React
// throws "window is not defined" as an unhandled error.
afterEach(() => cleanup());

describe("bug 14: cash-flow Saved tile", () => {
  it("counts pay that goes straight into an account, so the tiles add up like the diagram", () => {
    const imported = importProjectionLab(buildSyntheticExport() as never);
    const doc = imported.document;
    const plan = doc.plans[0]!;
    const result = simulate(buildSimulationInput(doc, plan.id));
    const index = buildEntityIndex(doc, plan);
    // 2026: the salary of 5,400 is paid into the current account without touching the cash pool.
    const first = buildSankey(result, 0, 0, "nominal", "grouped", index);
    const toAccounts = result.periods[0]!.ledger.filter(
      (e) => e.kind === "income" && e.to.startsWith("account:"),
    );
    const direct = toAccounts.reduce((s, e) => s + e.amount, 0);
    expect(direct).toBeGreaterThan(5000);
    expect(first.totals.saved).toBeGreaterThanOrEqual(direct);
    // Every year: receipts + unfunded gap = taxes + expense lines + saved + debt.
    for (let i = 0; i < result.periods.length; i++) {
      const t = buildSankey(result, i, i, "nominal", "grouped", index).totals;
      const out = t.taxes + t.expenses + t.saved + t.debt;
      expect(t.shortfall).toBeCloseTo(result.periods[i]!.totals.shortfall, 2);
      expect(Math.abs(t.inflow + t.shortfall - out), `year index ${i}`).toBeLessThan(1);
    }
  });
});

describe("bug 15: search finds items in the active plan", () => {
  it("lists the plan's income, expenses, milestones and flows by name", () => {
    const doc = createSampleDocument();
    const plan = doc.plans[0]!;
    const items = planItems(plan);
    const income = plan.income[0]!;
    const hit = items.find((x) => x.item === "income" && x.id === income.id);
    expect(hit?.name).toBe(income.name);
    expect(items.some((x) => x.item === "milestone")).toBe(true);
    expect(items.some((x) => x.item === "expense")).toBe(true);
    // Typing part of the name matches it.
    const q = income.name.toLowerCase().slice(0, 4);
    expect(
      scoreCommand({ label: hit!.name, group: "In this plan", hint: hit!.hint }, q),
    ).toBeGreaterThan(0);
    expect(SECTION_OF_ITEM.income).toBe("income");
    expect(SECTION_OF_ITEM.expense).toBe("expenses");
  });
});

describe("bug 16: charts refit when the print layout applies", () => {
  it("resizes on the print media query, beforeprint and afterprint", async () => {
    let onMedia: (() => void) | undefined;
    window.matchMedia = ((q: string) => ({
      matches: false,
      media: q,
      addEventListener: (_: string, fn: () => void) => {
        if (q === "print") onMedia = fn;
      },
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    })) as never;
    globalThis.ResizeObserver = class {
      observe() {}
      disconnect() {}
      unobserve() {}
    } as never;
    render(createElement(Chart, { build: () => ({}), ariaLabel: "test chart" }));
    await waitFor(() => expect(onMedia).toBeDefined());
    resize.mockClear();
    act(() => onMedia?.());
    expect(resize).toHaveBeenCalledTimes(1);
    // Print takes its snapshot without animation frames, so the new size is painted at once.
    expect(refreshImmediately).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new Event("beforeprint"));
      window.dispatchEvent(new Event("afterprint"));
    });
    expect(resize).toHaveBeenCalledTimes(3);
  });
});

describe("bug 18: the worst trial is the one that runs short earliest, and says so", () => {
  const trials = [
    { trial: 0, success: true, endNetWorthReal: 900_000, firstShortfallYear: null },
    // Failed early but ended with property equity: the worst outcome.
    { trial: 1, success: false, endNetWorthReal: 2_320_000, firstShortfallYear: 2057 },
    { trial: 2, success: false, endNetWorthReal: 150_000, firstShortfallYear: 2080 },
  ];
  const mc = {
    trialSummaries: trials,
    representativeTrials: {
      worst: { trial: 1 },
      p10: { trial: 1 },
      median: { trial: 2 },
      p90: { trial: 0 },
      best: { trial: 0 },
    },
    percentiles: [],
  };
  it("labels the ends worst and best, ranks by outcome and explains the order", () => {
    const onTrial = vi.fn();
    // TrialExplorer formats through useWorkspace(). Give it a workspace up front so no query (API call,
    // sample import) is still running when the test ends.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    client.setQueryData(["workspace"], { doc: createSampleDocument(), source: "sample" });
    render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(TrialExplorer, {
          mc: mc as never,
          det: {} as never,
          input: {} as never,
          settings: {} as never,
          example: true,
          trial: null,
          onTrial,
          filter: null,
        }),
      ),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Worst" }));
    expect(onTrial).toHaveBeenLastCalledWith(1);
    fireEvent.click(screen.getByRole("radio", { name: "Best" }));
    expect(onTrial).toHaveBeenLastCalledWith(0);
    // The scrubber walks the same order: its first step is the earliest failure.
    const scrub = screen.getByLabelText(/from worst outcome to best/i);
    fireEvent.change(scrub, { target: { value: "1" } });
    expect(onTrial).toHaveBeenLastCalledWith(2);
    fireEvent.change(scrub, { target: { value: "2" } });
    expect(onTrial).toHaveBeenLastCalledWith(0);
    expect(screen.getByText(/the worst is the one that runs short/i)).toBeTruthy();
    expect(client.isFetching()).toBe(0);
    cleanup();
    client.clear();
  });
});
