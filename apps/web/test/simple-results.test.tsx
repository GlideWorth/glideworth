/**
 * The Results page in Simple view: a one-sentence verdict, one line of what you have over time with
 * 5, 10 or 15 years / Whole plan, "Show what it's made of", and a shorter, plainer table. Detailed keeps
 * today's controls and columns.
 */
import {
  buildSimulationInput,
  type GlideworthDocument,
  type Plan,
  type ProjectionResult,
  type SimulationInput,
  simulate,
  unpaidLoans,
} from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChartPrefs } from "../src/components/charts/chart-prefs";
import { buildEntityIndex, tableColumns } from "../src/features/results/model";
import { resultsVerdict } from "../src/features/results/verdict";
import { columnsForView, simpleDefaultColumns } from "../src/features/results/year-table";
import { makeFormatter, type Workspace } from "../src/lib/workspace";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await (await import("./cloud-helpers")).routerMock(importOriginal as never)),
  useRouterState: () => "/results",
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
const money = (v: number) => f.money(v, true);

function run(doc: GlideworthDocument, plan: Plan): ProjectionResult {
  const input = buildSimulationInput(doc, plan.id);
  return simulate({ ...input, options: { ...input.options, strict: false } });
}

const doc = createSampleDocument();
const plan = doc.plans.find((p) => p.isMain)!;
const result = run(doc, plan);
/** The same plan with spending far above what the household can afford. */
const shortPlan: Plan = {
  ...plan,
  expenses: plan.expenses.map((e, i) =>
    i === 0 ? { ...e, amount: { ...e.amount, value: e.amount.value * 6 } } : e,
  ),
};
const shortResult = run({ ...doc, plans: [shortPlan] }, shortPlan);
/**
 * The sample with its car loan's payment far below its interest: 24% a year on $12,600 is $252 a
 * month, and $100 is paid, so the amount owed grows for the whole plan.
 */
const loanDoc: GlideworthDocument = {
  ...doc,
  finances: {
    ...doc.finances,
    debts: doc.finances.debts.map((d) => ({
      ...d,
      interest: { ...d.interest, apr: 0.24 },
      monthlyPayment: { value: 100, basis: "nominal" as const },
    })),
  },
};
const loanInput: SimulationInput = buildSimulationInput(loanDoc, plan.id);
const loanResult = run(loanDoc, plan);
const unpaid = {
  loans: unpaidLoans(loanInput, loanResult),
  money: (v: number, c: string) => f.moneyIn(v, c, true),
};

function mount(v: "simple" | "detailed", r = result, p = plan, input?: SimulationInput) {
  view = v;
  analysis = {
    plan: p,
    doc,
    input,
    result: r,
    ms: 12,
    isLoading: false,
    error: null,
    index: buildEntityIndex(doc, p),
    basis: "real",
    f,
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData<Workspace>(["workspace"], { doc, source: "sample" } as Workspace);
  return import("../src/features/results/results-view").then(({ ResultsView }) =>
    render(
      <QueryClientProvider client={qc}>
        <ResultsView />
      </QueryClientProvider>,
    ),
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
  act(() => {
    useChartPrefs.getState().setTableColumns(null);
    useChartPrefs.getState().setSimpleTableColumns(null);
  });
});

describe("the verdict", () => {
  it("says every year is covered for a funded plan, with the figures behind it", () => {
    expect(result.summary.success).toBe(true);
    const v = resultsVerdict(result, "real", money)!;
    expect(v.tone).toBe("positive");
    expect(v.headline).toBe("Every year's spending is covered.");
    const last = result.periods.at(-1)!;
    expect(v.detail).toContain(`You stop working in ${result.summary.retirementYear}.`);
    expect(v.detail).toContain(`at the end of ${last.year}, in today's money.`);
    expect(resultsVerdict(result, "nominal", money)!.detail).toContain("in future money");
  });

  it("adds a note naming a loan that is never paid off, and the amount it owes at the end", () => {
    expect(loanResult.summary.success).toBe(true);
    const [loan] = unpaid.loans;
    expect(loan!.name).toBe("Car loan");
    const v = resultsVerdict(loanResult, "real", money, unpaid)!;
    // Spending is still covered: the headline stays, but it is no longer an unqualified all-clear.
    expect(v.headline).toBe("Every year's spending is covered.");
    expect(v.note).toBe(
      `But Car loan is never paid off: it owes ${f.moneyIn(loan!.endBalanceReal, "USD", true)} at the end of ${loan!.endYear}, in today's money.`,
    );
    expect(resultsVerdict(loanResult, "nominal", money, unpaid)!.note).toContain(
      `owes ${f.moneyIn(loan!.endBalance, "USD", true)} at the end of ${loan!.endYear}, in future money.`,
    );
  });

  it("adds no note when every loan is paid off", () => {
    const input = buildSimulationInput(doc, plan.id);
    const none = { loans: unpaidLoans(input, result), money: unpaid.money };
    expect(none.loans).toEqual([]);
    expect(resultsVerdict(result, "real", money, none)!.note).toBeUndefined();
  });

  it("says when the money runs short for a plan with a shortfall", () => {
    expect(shortResult.summary.success).toBe(false);
    const year = shortResult.summary.firstShortfallYear!;
    const years = shortResult.periods.filter((p) => p.status === "shortfall").length;
    const v = resultsVerdict(shortResult, "real", money)!;
    expect(v.tone).toBe("negative");
    expect(v.headline).toBe(`Your money runs short in ${year}.`);
    expect(v.detail).toContain(`${years === 1 ? "one year" : `${years} years`} of the plan`);
    expect(v.detail).toContain(`starting in ${year}`);
  });
});

describe("table columns by view", () => {
  const all = tableColumns(result, buildEntityIndex(doc, plan));

  it("Detailed keeps the full list, labels and order as they are", () => {
    expect(columnsForView(all, false)).toBe(all);
  });

  it("Simple starts with year, ages, money in, spending, tax and what you have", () => {
    const cols = columnsForView(all, true);
    const ids = simpleDefaultColumns(cols);
    const people = doc.household.people;
    expect(ids).toEqual([
      "year",
      ...people.map((p) => `age:${p.id}`),
      "income",
      "spending",
      "taxes",
      "netWorth",
    ]);
    const label = (id: string) => cols.find((c) => c.id === id)!.label;
    expect(label("income")).toBe("Money in");
    expect(label("taxes")).toBe("Tax");
    expect(label("netWorth")).toBe("What you have");
    expect(label(`age:${people[0]!.id}`)).toBe(`${people[0]!.name}'s age`);
    // Every other column is still there to choose.
    expect(cols).toHaveLength(all.length);
  });
});

describe("Results page", () => {
  it("Simple: verdict, one line with two ranges, the breakdown in place, a plainer table", async () => {
    await mount("simple");
    expect(screen.getByText("Every year's spending is covered.")).toBeTruthy();
    // Hidden in Simple.
    expect(screen.queryByRole("combobox", { name: "Chart mode" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Chart type" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Horizontal axis" })).toBeNull();
    expect(screen.queryByText("Patterns")).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Display range" })).toBeNull();
    expect(screen.queryByText("Annualised")).toBeNull();
    expect(screen.queryByText(/ms in a worker/)).toBeNull();
    // Four ranges.
    const ranges = screen.getByRole("radiogroup", { name: "Time shown" });
    expect(
      within(ranges)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["5 years", "10 years", "15 years", "Whole plan"]);
    expect(screen.getByRole("slider", { name: "Year on the chart and timeline" })).toBeTruthy();
    // The breakdown, in place.
    const show = screen.getByRole("button", { name: /Show what it's made of/ });
    expect(show.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(show);
    expect(screen.getByRole("button", { name: /Show one line/ })).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "Year on the chart and timeline" })).toBeNull();
    // The table: plain headers, the chooser and CSV still there.
    const table = screen.getByRole("table");
    const years = within(table).getAllByRole("button", { name: /Open year detail for/ });
    expect(years).toHaveLength(result.periods.length);
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads).toEqual([
      "Year",
      ...doc.household.people.map((p) => `${p.name}'s age`),
      "Money in",
      "Spending",
      "Tax",
      "What you have",
    ]);
    expect(screen.getByRole("button", { name: /Columns/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /CSV/ })).toBeTruthy();
  });

  it("Simple: a plan with a shortfall leads with when the money runs short", async () => {
    await mount("simple", shortResult, shortPlan);
    expect(
      screen.getByText(`Your money runs short in ${shortResult.summary.firstShortfallYear}.`),
    ).toBeTruthy();
  });

  it("Simple: a loan that is never paid off is named under the verdict", async () => {
    await mount("simple", loanResult, plan, loanInput);
    expect(screen.getByText("Every year's spending is covered.")).toBeTruthy();
    expect(screen.getByText(/^But Car loan is never paid off: it owes /)).toBeTruthy();
  });

  it("Detailed: Fully funded says a loan is never paid off instead of “every year is covered”", async () => {
    await mount("detailed", loanResult, plan, loanInput);
    expect(screen.getByText("Fully funded")).toBeTruthy();
    expect(screen.getByText("But Car loan is never paid off")).toBeTruthy();
    expect(screen.queryByText("Every year’s spending is covered")).toBeNull();
  });

  it("Detailed is unchanged: every chart control, no verdict, the full table", async () => {
    await mount("detailed");
    expect(screen.queryByText("Every year's spending is covered.")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Chart mode" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Chart type" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Horizontal axis" })).toBeTruthy();
    expect(screen.getByText("Patterns")).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Display range" })).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: "Time shown" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Show what it's made of/ })).toBeNull();
    expect(screen.getByText("Data table")).toBeTruthy();
    const heads = within(screen.getByRole("table"))
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads).toContain("Net worth");
    expect(heads).toContain("Income");
    expect(heads).toContain("Savings rate");
    expect(heads).not.toContain("Money in");
  });

  it("each view keeps its own table columns", async () => {
    act(() => useChartPrefs.getState().setSimpleTableColumns(["year", "netWorth"]));
    await mount("detailed");
    expect(useChartPrefs.getState().tableColumns).toBeNull();
    expect(
      within(screen.getByRole("table"))
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toContain("Income");
  });
});
