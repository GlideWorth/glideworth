/**
 * Cash flow opens on the plan's first full year: a plan that starts in November opens on the next
 * year (the partial year stays one click away, with its note), and a plan that starts in January
 * opens on its first year.
 */
import { buildSimulationInput, simulate } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CashFlowView } from "../src/features/cashflow/cashflow-page";
import { buildEntityIndex } from "../src/features/results/model";
import { makeFormatter } from "../src/lib/workspace";

vi.mock("../src/components/charts/echarts-runtime", () => ({
  init: () => ({
    setOption: () => {},
    resize: () => {},
    getZr: () => ({ on: () => {}, refreshImmediately: () => {} }),
    on: () => {},
    off: () => {},
    dispatchAction: () => {},
    dispose: () => {},
  }),
}));

const analysis = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("../src/features/results/use-analysis", () => ({ useAnalysis: () => analysis.current }));

async function openCashFlow(asOf: string) {
  const doc = createSampleDocument();
  doc.finances.asOf = asOf;
  const plan = doc.plans.find((p) => p.isMain)!;
  const input = buildSimulationInput(doc, plan.id);
  const result = simulate({ ...input, options: { ...input.options, strict: false } });
  analysis.current = {
    plan,
    doc,
    workspace: { doc },
    input,
    result,
    isLoading: false,
    error: null,
    refetch: () => {},
    index: buildEntityIndex(doc, plan),
    basis: "real",
    f: makeFormatter({ locale: "en-US", currency: "USD" }, false),
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(["workspace"], { doc, source: "sample" });
  const router = createRouter({
    routeTree: createRootRoute({ component: CashFlowView }),
    history: createMemoryHistory({ initialEntries: ["/cashflow"] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Back to first year" });
  return result;
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Cash flow opens on the first full year", () => {
  it("skips a November start's two-month year, which stays selectable with its note", async () => {
    const result = await openCashFlow("2026-11");
    const [first, second] = result.periods;
    expect(first!.months).toBe(2);
    expect(screen.getByRole("heading", { name: new RegExp(`^${second!.year} ·`) })).toBeTruthy();
    expect(screen.queryByText(/covers only 2 months/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Back to first year" }));
    expect(
      screen.getByRole("heading", { name: new RegExp(`^${first!.year} \\(Nov–Dec, 2 months\\)`) }),
    ).toBeTruthy();
    expect(screen.getByText(/covers only 2 months/)).toBeTruthy();
  });

  it("opens on the first year when the plan starts in January", async () => {
    const result = await openCashFlow("2027-01");
    expect(result.periods[0]!.months).toBe(12);
    expect(screen.getByRole("heading", { name: /^2027 ·/ })).toBeTruthy();
  });
});
