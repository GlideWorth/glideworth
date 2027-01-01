/**
 * Simple view shows every page. Pages that could overwhelm lead with a plain answer and fold the
 * rest behind "Show details", collapsed at first and remembered per page; Detailed shows everything
 * with no button. Simple-view renders also stay free of unexplained finance jargon.
 */
import {
  buildSimulationInput,
  type GlideworthDocument,
  type Plan,
  type ProjectionResult,
  simulate,
} from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSimpleDetails } from "../src/components/layout/simple-details";
import { buildEntityIndex } from "../src/features/results/model";
import { makeFormatter, type Workspace } from "../src/lib/workspace";
import { JARGON, plainText } from "./jargon";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await (await import("./cloud-helpers")).routerMock(importOriginal as never)),
  useRouterState: () => "/",
}));
vi.mock("../src/components/charts/echarts-runtime", () => ({
  init: () => ({
    setOption() {},
    resize() {},
    on() {},
    off() {},
    dispose() {},
    dispatchAction() {},
    getZr: () => ({ on() {}, off() {} }),
  }),
}));

let view: "simple" | "detailed" = "simple";
vi.mock("../src/lib/view-mode", () => ({
  useViewMode: () => ({ mode: view, chosen: true, setMode: () => {} }),
}));

let analysis: Record<string, unknown> = {};
vi.mock("../src/features/results/use-analysis", () => ({ useAnalysis: () => analysis }));

const f = makeFormatter({ locale: "en-US", currency: "USD" }, false);

function run(doc: GlideworthDocument, plan: Plan): ProjectionResult {
  const input = buildSimulationInput(doc, plan.id);
  return simulate({ ...input, options: { ...input.options, strict: false } });
}

const base = createSampleDocument();
const main = base.plans.find((p) => p.isMain)!;
/** A second plan, so Compare has something to compare. */
const other: Plan = {
  ...structuredClone(main),
  id: "plan-other",
  name: "Spend more",
  isMain: false,
  expenses: main.expenses.map((e, i) =>
    i === 0 ? { ...e, amount: { ...e.amount, value: e.amount.value * 1.5 } } : e,
  ),
};
const doc: GlideworthDocument = {
  ...base,
  plans: [main, other],
  progress: [
    {
      id: "snap-1",
      householdId: base.household.id,
      date: "2025-01-01",
      source: "manual",
      netWorth: 400000,
      assets: 450000,
      liabilities: 50000,
      byCategory: {},
      accounts: [],
      realAssets: [],
      debts: [],
    },
    {
      id: "snap-2",
      householdId: base.household.id,
      date: "2026-01-01",
      source: "manual",
      netWorth: 460000,
      assets: 500000,
      liabilities: 40000,
      byCategory: {},
      accounts: [],
      realAssets: [],
      debts: [],
    },
  ] as GlideworthDocument["progress"],
};
const result = run(doc, main);
const input = buildSimulationInput(doc, main.id);

async function mount(
  v: "simple" | "detailed",
  load: () => Promise<ComponentType>,
  over: Record<string, unknown> = {},
) {
  view = v;
  analysis = {
    plan: main,
    doc,
    input,
    result,
    ms: 12,
    isLoading: false,
    error: null,
    index: buildEntityIndex(doc, main),
    basis: "real",
    f,
    workspace: { doc, source: "sample" },
    ...over,
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData<Workspace>(["workspace"], { doc, source: "sample" } as Workspace);
  const View = await load();
  return render(
    <QueryClientProvider client={qc}>
      <View />
    </QueryClientProvider>,
  );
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
  localStorage.clear();
  act(() => resetSimpleDetails());
});

/** Each simplified page, with a heading only its details show. */
const PAGES: {
  name: string;
  load: () => Promise<ComponentType>;
  detail: string | RegExp;
}[] = [
  {
    name: "Progress",
    load: () => import("../src/features/progress/progress-page").then((m) => m.ProgressView),
    detail: "Recorded values",
  },
  {
    name: "Cash flow",
    load: () => import("../src/features/cashflow/cashflow-page").then((m) => m.CashFlowView),
    detail: "Income vs outgoings",
  },
  {
    name: "Taxes",
    load: () => import("../src/features/taxes/taxes-page").then((m) => m.TaxesView),
    detail: "Effective and marginal rate",
  },
  {
    name: "Compare plans",
    load: () => import("../src/features/compare/compare-page").then((m) => m.CompareView),
    detail: "Metrics and differences",
  },
  {
    name: "Estate",
    load: () => import("../src/features/estate/estate-page").then((m) => m.EstateView),
    detail: "What passes to whom",
  },
  {
    name: "Chance of success",
    load: () => import("../src/features/chance/chance-page").then((m) => m.ChanceView),
    detail: /Method/,
  },
  {
    name: "Insights",
    load: () => import("../src/features/insights/insights-view").then((m) => m.InsightsView),
    detail: /How do drawdown and tax strategies compare/,
  },
];

describe("simplified pages", () => {
  for (const page of PAGES) {
    it(`${page.name}: Simple leads with a summary and reveals the details on click`, async () => {
      await mount("simple", page.load);
      expect(await screen.findByRole("heading", { level: 1, name: page.name })).toBeTruthy();
      const button = await screen.findByRole("button", { name: /Show details/ });
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByText(page.detail)).toBeNull();
      fireEvent.click(button);
      expect(
        screen.getByRole("button", { name: /Hide details/ }).getAttribute("aria-expanded"),
      ).toBe("true");
      await waitFor(() => expect(screen.getAllByText(page.detail).length).toBeGreaterThan(0));
    });

    it(`${page.name}: Detailed shows everything with no Show details button`, async () => {
      await mount("detailed", page.load);
      expect(await screen.findByRole("heading", { level: 1, name: page.name })).toBeTruthy();
      await waitFor(() => expect(screen.getAllByText(page.detail).length).toBeGreaterThan(0));
      expect(screen.queryByRole("button", { name: /Show details|Hide details/ })).toBeNull();
      expect(screen.queryByRole("region", { name: "In short" })).toBeNull();
    });
  }

  it("leads with one plain sentence where there is an answer to give", async () => {
    for (const page of PAGES.filter((p) =>
      ["Progress", "Cash flow", "Taxes", "Compare plans", "Estate"].includes(p.name),
    )) {
      await mount("simple", page.load);
      expect((await screen.findByRole("region", { name: "In short" })).textContent).toMatch(/\$/);
      cleanup();
    }
  });

  it("Taxes: the selected year shows its bands and a rate for every income type", async () => {
    const plan: Plan = { ...main, tax: { ...main.tax, mode: "estimate" } };
    const estimated = { ...doc, plans: [plan, other] };
    const taxes = PAGES.find((p) => p.name === "Taxes")!;
    await mount("detailed", taxes.load, {
      plan,
      doc: estimated,
      input: buildSimulationInput(estimated, plan.id),
      result: run(estimated, plan),
    });
    const row = screen.getByRole("cell", { name: "Other ordinary income" }).closest("tr")!;
    expect(row.textContent).toMatch(/\d+(\.\d+)?%/);
    expect(screen.getByText(/bands indexed to/)).toBeTruthy();
    expect(screen.queryByText(/Bands could not be computed/)).toBeNull();
  });

  it("remembers an opened page, and only that page", async () => {
    const taxes = PAGES.find((p) => p.name === "Taxes")!;
    const estate = PAGES.find((p) => p.name === "Estate")!;
    await mount("simple", taxes.load);
    fireEvent.click(screen.getByRole("button", { name: /Show details/ }));
    expect(JSON.parse(localStorage.getItem("glideworth.simple-details")!)).toEqual({ taxes: true });
    cleanup();
    await mount("simple", taxes.load);
    expect(screen.getByRole("button", { name: /Hide details/ })).toBeTruthy();
    cleanup();
    await mount("simple", estate.load);
    expect(screen.getByRole("button", { name: /Show details/ })).toBeTruthy();
  });

  it("works when the browser refuses storage", async () => {
    const taxes = PAGES.find((p) => p.name === "Taxes")!;
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await mount("simple", taxes.load);
    fireEvent.click(screen.getByRole("button", { name: /Show details/ }));
    expect(screen.getByText("Effective and marginal rate")).toBeTruthy();
    spy.mockRestore();
  });
});

const MAIN_PAGES: { name: string; load: () => Promise<ComponentType> }[] = [
  ...PAGES,
  {
    name: "Results",
    load: () => import("../src/features/results/results-view").then((m) => m.ResultsView),
  },
  {
    name: "Custom charts",
    load: () => import("../src/features/builder/builder-page").then((m) => m.BuilderView),
  },
];

describe("plain words in Simple view", () => {
  for (const page of MAIN_PAGES) {
    it(`${page.name} shows no unexplained jargon`, async () => {
      const { container } = await mount("simple", page.load);
      await new Promise((r) => setTimeout(r, 0));
      const text = plainText(container);
      for (const term of JARGON) expect(text, `${page.name}: ${term}`).not.toMatch(term);
    });
  }

  it("Detailed keeps the precise terms", async () => {
    const { container } = await mount("detailed", PAGES.find((p) => p.name === "Taxes")!.load);
    expect(container.textContent).toMatch(/marginal/i);
  });
});

describe("Compare plans", () => {
  const load = () => import("../src/features/compare/compare-page").then((m) => m.CompareView);
  it("keeps a chosen baseline across remounts and active plan changes, scoped to the household", async () => {
    await mount("detailed", load);
    fireEvent.click(await screen.findByText("Make baseline"));
    cleanup();
    const baseline = async () => (await screen.findByText("Baseline")).closest("th")!.textContent;
    await mount("detailed", load);
    expect(await baseline()).toContain(other.name);
    cleanup();
    await mount("detailed", load, { plan: other });
    expect(await baseline()).toContain(other.name);
    cleanup();
    await mount("detailed", load, { doc: { ...doc, household: { ...doc.household, id: "new" } } });
    expect(await baseline()).toContain(main.name);
    cleanup();
    await mount("detailed", load, {
      doc: { ...doc, plans: [main, { ...other, id: "replacement" }] },
    });
    expect(await baseline()).toContain(main.name);
  });

  it("resolves age and retirement references on the correct side in both directions", async () => {
    const copy = structuredClone(other);
    const pay = copy.income[0]!;
    pay.amount.value = 90000;
    pay.partTime = {
      share: 2 / 3,
      range: {
        start: { kind: "age", personId: pay.owner, age: 44, offsetMonths: -2 },
        end: { kind: "milestone", milestoneId: copy.milestones[0]!.id, offsetMonths: 0 },
        endInclusive: false,
      },
    };
    copy.milestones[0]!.criteria = [{ kind: "date", date: "2048-01", when: "at" }];
    await mount("detailed", load, { doc: { ...doc, plans: [main, copy] } });
    expect((await screen.findByText(/part-time schedule.*2028–2047/)).textContent).toContain(
      "$60,000",
    );
    fireEvent.click(screen.getByText("Make baseline"));
    expect((await screen.findByText(/part-time schedule.*2028–2047/)).textContent).toMatch(
      /\$60,000.*→/,
    );
  });

  it("omits user labels and unmarked numbers in notes from visible and accessible text", async () => {
    const { useUi } = await import("../src/stores/ui");
    const copy = {
      ...other,
      name: "Custom 123,456",
      income: other.income.map((e) => ({ ...e, notes: "60,000 today / 90,000 full time" })),
    };
    const { container } = await mount("detailed", load, { doc: { ...doc, plans: [main, copy] } });
    await screen.findAllByText(/60,000 today/);
    try {
      act(() => useUi.getState().setHideAmounts(true));
      expect(container.innerHTML).not.toMatch(/60,000 today|Custom 123,456/);
      expect(screen.getByRole("button", { name: /Make baseline.*Plan 2/ })).toBeTruthy();
    } finally {
      act(() => useUi.getState().setHideAmounts(false));
    }
  });
});
