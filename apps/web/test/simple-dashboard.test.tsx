/**
 * The dashboard in Simple view: a verdict shared with Results, three plain tiles, one line of what you
 * have (with the breakdown in place), two next steps, milestones and things to check. Detailed keeps
 * every tile, chart and card, and Customise. Customise only changes the Detailed layout.
 */
import {
  buildPartnerSummary,
  buildSimulationInput,
  type GlideworthDocument,
  type Plan,
  type ProjectionResult,
  simulate,
} from "@glideworth/core";
import {
  createSampleDocument,
  createUaeSampleDocument,
  createUkSampleDocument,
} from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { JARGON, plainText } from "./jargon";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChartPrefs } from "../src/components/charts/chart-prefs";
import { periodAge } from "../src/features/results/model";
import { dashboardVerdict, resultsVerdict } from "../src/features/results/verdict";
import { financesPosition, unpaidLoans } from "@glideworth/core";
import { makeFormatter, type Workspace } from "../src/lib/workspace";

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

function run(doc: GlideworthDocument, plan: Plan): ProjectionResult {
  const input = buildSimulationInput(doc, plan.id);
  return simulate({ ...input, options: { ...input.options, strict: false } });
}

const fmt = (doc: GlideworthDocument) =>
  makeFormatter({ locale: "en-US", currency: doc.household.currency }, false);

const doc = createSampleDocument();
const plan = doc.plans.find((p) => p.isMain)!;
const result = run(doc, plan);
const f = fmt(doc);
const money = (v: number) => f.money(v, true);
const people = doc.household.people;
/** The same plan with spending far above what the household can afford. */
const shortPlan: Plan = {
  ...plan,
  expenses: plan.expenses.map((e, i) =>
    i === 0 ? { ...e, amount: { ...e.amount, value: e.amount.value * 6 } } : e,
  ),
};
const shortResult = run({ ...doc, plans: [shortPlan] }, shortPlan);

function mount(v: "simple" | "detailed", d = doc, p?: Plan, r?: ProjectionResult) {
  view = v;
  const pl = p ?? d.plans.find((x) => x.isMain) ?? d.plans[0]!;
  analysis = {
    plan: pl,
    doc: d,
    input: buildSimulationInput(d, pl.id),
    result: r ?? run(d, pl),
    isLoading: false,
    error: null,
    basis: "real",
    f: fmt(d),
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData<Workspace>(["workspace"], { doc: d, source: "sample" } as Workspace);
  return import("../src/features/dashboard/dashboard-view").then(({ DashboardView }) =>
    render(
      <QueryClientProvider client={qc}>
        <DashboardView />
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
  act(() => useChartPrefs.setState({ dashboardWidgets: {} }));
});

describe("the dashboard verdict", () => {
  it("a funded plan: when work stops and how long the money lasts, by age", () => {
    expect(result.summary.success).toBe(true);
    const v = dashboardVerdict(result, "real", money, people, plan.milestones)!;
    expect(v.tone).toBe("positive");
    const last = result.periods.at(-1)!;
    const who = people.find((p) => periodAge(last, p.id) !== null)!;
    const age = periodAge(last, who.id);
    expect(v.headline).toBe(
      people.length === 1
        ? `You can stop working in ${result.summary.retirementYear}, and your money lasts to age ${age}.`
        : `You can stop working in ${result.summary.retirementYear}, and your money lasts until ${who.name} is ${age}.`,
    );
    expect(v.detail).toContain("when work stops.");
    expect(v.detail).toContain(`at the end of ${last.year}, in today's money.`);
  });

  it("a funded plan with a loan that is never paid off: the verdict names it", () => {
    // The sample's car loan at 24% a year with a $100 payment: its interest is about $252 a month.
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
    const r = run(loanDoc, plan);
    const loans = unpaidLoans(buildSimulationInput(loanDoc, plan.id), r);
    const moneyIn = (v: number, c: string) => f.moneyIn(v, c, true);
    const v = dashboardVerdict(r, "real", money, people, plan.milestones, {
      loans,
      money: moneyIn,
    })!;
    expect(v.tone).toBe("positive");
    expect(v.note).toBe(
      `But Car loan is never paid off: it owes ${moneyIn(loans[0]!.endBalanceReal, "USD")} at the end of ${loans[0]!.endYear}, in today's money.`,
    );
    expect(
      dashboardVerdict(result, "real", money, people, plan.milestones, {
        loans: [],
        money: moneyIn,
      })!.note,
    ).toBeUndefined();
  });

  it("one person (the UK sample): 'to age N' and their age when work stops", () => {
    const uk = createUkSampleDocument();
    const ukPlan = uk.plans.find((p) => p.isMain) ?? uk.plans[0]!;
    const r = run(uk, ukPlan);
    const one = uk.household.people;
    expect(one).toHaveLength(1);
    const last = r.periods.at(-1)!;
    const retire = ukPlan.milestones.find((m) => m.kind === "retirement")!;
    const atStop = r.milestones.find((m) => m.milestoneId === retire.id)!;
    const v = dashboardVerdict(r, "real", fmt(uk).money, one, ukPlan.milestones)!;
    expect(v.headline).toBe(
      `You can stop working in ${r.summary.retirementYear}, and your money lasts to age ${periodAge(last, one[0]!.id)}.`,
    );
    expect(v.detail).toMatch(
      new RegExp(`^${one[0]!.name} is ${Math.floor(atStop.ages[one[0]!.id]!)} when work stops\\.`),
    );
  });

  it("says each person's age on the day work stops, as Plan in brief does (finding 9)", () => {
    // Jordan, born October 1986, is 54 when the sample retires in March 2041 (55 only later that
    // year). The dashboard used to give the age reached during 2041 (55).
    const summary = buildPartnerSummary({ input: buildSimulationInput(doc, plan.id), result });
    const v = dashboardVerdict(result, "real", money, people, plan.milestones)!;
    const retire = result.milestones.find((m) => m.milestoneId === "ms-retire")!;
    expect(retire.month).toMatch(/^2041-/);
    for (const p of people) {
      const age = Math.floor(retire.ages[p.id]!);
      expect(v.detail).toContain(`${p.name}${p === people[0] ? " is" : ""} ${age}`);
      expect(summary.stopWork.text).toContain(`${p.name} is ${age}`);
    }
    const jordan = people.find((p) => p.name === "Jordan")!;
    expect(Math.floor(retire.ages[jordan.id]!)).toBe(54);
    expect(v.detail).toContain("Jordan 54 when work stops");
  });

  it("finds the retirement milestone by kind, so a renamed one still gives ages", () => {
    const renamed: Plan = {
      ...plan,
      milestones: plan.milestones.map((m) =>
        m.kind === "retirement" ? { ...m, id: "stop-work", name: "Stop work" } : m,
      ),
    };
    const json = JSON.stringify(renamed).replaceAll('"ms-retire"', '"stop-work"');
    const p2 = JSON.parse(json) as Plan;
    const r2 = run({ ...doc, plans: [p2] }, p2);
    const v = dashboardVerdict(r2, "real", money, people, p2.milestones)!;
    expect(v.detail).toContain("when work stops");
  });

  it("a plan with a shortfall says when the money runs short, like Results", () => {
    const v = dashboardVerdict(shortResult, "real", money, people, shortPlan.milestones)!;
    const r = resultsVerdict(shortResult, "real", money)!;
    expect(v.tone).toBe("negative");
    expect(v.headline).toBe(r.headline);
    expect(v.headline).toBe(`Your money runs short in ${shortResult.summary.firstShortfallYear}.`);
    // The table is not on the dashboard, so it is not mentioned.
    expect(v.detail).not.toContain("table");
  });
});

describe("Dashboard in Simple view", () => {
  it("shows the verdict, three plain tiles, one line, two next steps and the kept cards", async () => {
    await mount("simple");
    expect(screen.getByRole("button", { name: "Compare options" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "In short" }).textContent).toContain(
      "You can stop working in",
    );
    for (const label of ["What you have now", "Stop working", "Chance it lasts"])
      expect(screen.getByText(label)).toBeTruthy();
    // Run it, when no chance of success has been run.
    expect(screen.getByRole("link", { name: "Run it" })).toBeTruthy();
    // Hidden in Simple.
    for (const gone of [
      "Financial independence",
      "Withdrawal rate",
      "Net worth today",
      "Projected net worth",
      "Assets & liabilities",
      "Plans",
      "Quick actions",
      "Assumption audit",
      "Simulation warnings",
    ])
      expect(screen.queryByText(gone)).toBeNull();
    expect(screen.queryByText(/^Spending in /)).toBeNull();
    expect(screen.queryByText(/Coast FI/)).toBeNull();
    // The Simple Results chart, with its breakdown in place.
    expect(screen.getByText("What you have over time")).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Year on the chart and timeline" })).toBeTruthy();
    const show = screen.getByRole("button", { name: /Show what it's made of/ });
    fireEvent.click(show);
    expect(screen.getByRole("button", { name: /Show one line/ })).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "Year on the chart and timeline" })).toBeNull();
    // Next steps.
    const next = screen.getByRole("navigation", { name: "Next steps" });
    expect(
      within(next)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(["/plans/active", "/finances"]);
    expect(within(next).getByText("Change your plan")).toBeTruthy();
    expect(within(next).getByText("Update what you have")).toBeTruthy();
    // Kept cards, with plain labels.
    expect(screen.getByText("Upcoming milestones")).toBeTruthy();
    expect(screen.getByText("Things to check")).toBeTruthy();
    expect(screen.getByText("Worth a look")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ideas and checks/ })).toBeTruthy();
  });

  it("leads with when the money runs short for a plan with a shortfall", async () => {
    await mount("simple", { ...doc, plans: [shortPlan] }, shortPlan, shortResult);
    expect(
      screen.getByText(`Your money runs short in ${shortResult.summary.firstShortfallYear}.`),
    ).toBeTruthy();
  });

  it("Customise is not offered, and the saved Detailed layout is left as it was", async () => {
    act(() => useChartPrefs.getState().setDashboardWidget("milestones", false));
    const saved = structuredClone(useChartPrefs.getState().dashboardWidgets);
    await mount("simple");
    expect(screen.queryByRole("button", { name: /Customise/ })).toBeNull();
    // Simple's layout is fixed: a card hidden in Detailed still shows here.
    expect(screen.getByText("Upcoming milestones")).toBeTruthy();
    expect(useChartPrefs.getState().dashboardWidgets).toEqual(saved);
    cleanup();
    await mount("detailed");
    expect(screen.getByRole("button", { name: /Customise/ })).toBeTruthy();
    expect(screen.queryByText("Upcoming milestones")).toBeNull();
  });

  it.each([
    ["UK", createUkSampleDocument()],
    ["UAE", createUaeSampleDocument()],
  ])("reads in the %s household's own currency", async (_name, d) => {
    await mount("simple", d);
    const pl = d.plans.find((x) => x.isMain) ?? d.plans[0]!;
    const tile = screen.getByText("What you have now").parentElement!;
    expect(tile.textContent).toContain(
      fmt(d).money(
        financesPosition(d.finances, d.household, pl.assumptions.fxRates).netWorth,
        true,
      ),
    );
    expect(screen.getByRole("region", { name: "In short" }).textContent).toMatch(
      /You can stop working in \d{4}|Your money runs short in \d{4}|Every year's spending is covered/,
    );
  });
});

describe("Dashboard in Detailed view is unchanged", () => {
  it("keeps every tile, the bar chart, Coast FI line, every card and Customise", async () => {
    await mount("detailed");
    expect(screen.getByRole("button", { name: "Compare options" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "In short" })).toBeNull();
    for (const label of [
      "Net worth today",
      "Retirement",
      "Financial independence",
      "Chance of success",
      "Withdrawal rate",
      "Projected net worth",
      "Upcoming milestones",
      "Things to check",
      "Assets & liabilities",
      "Quick actions",
    ])
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(screen.getByText(/^Spending in /)).toBeTruthy();
    const { fiMetrics } = await import("../src/features/dashboard/dashboard-view");
    const metrics = fiMetrics(result, plan, people);
    const spending = screen.getByText(/^Spending in /).parentElement!;
    expect(spending.textContent).toContain(f.money(metrics.spendingReal!, true));
    expect(spending.textContent).not.toContain(f.money(metrics.spendingReal!, false));
    const independence = screen.getByText("Financial independence").parentElement!;
    expect(independence.textContent).toMatch(/in \d+ years · when work becomes optional/);
    expect(independence.textContent).not.toMatch(/when work stops/);
    expect(independence.textContent).not.toMatch(/When work becomes optional/);
    expect(screen.getByText("Timeline")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Insights/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Customise/ })).toBeTruthy();
    expect(screen.queryByText("What you have over time")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Next steps" })).toBeNull();
  });
});

describe("plain words on the Simple dashboard", () => {
  it("shows no unexplained jargon", async () => {
    const { container } = await mount("simple");
    const text = plainText(container);
    for (const term of JARGON) expect(text, String(term)).not.toMatch(term);
  });
});
