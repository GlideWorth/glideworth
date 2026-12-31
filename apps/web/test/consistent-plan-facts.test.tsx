/**
 * Pages that state the same fact about a plan read it from one place (bug hunt 2026-12-10):
 * - the dashboard's "Things to check" runs the same audit as Insights, with the projection (finding 10);
 * - the dashboard, Plan in brief, the report and Compare show the same chance of success (finding 11);
 * - a milestone set on a figure is dated by its year everywhere, not "Dec" (finding 12);
 * - the Retirement tile finds the retirement milestone by kind, not by id or name (finding 16).
 */
import {
  buildSimulationInput,
  type GlideworthDocument,
  type MonteCarloResult,
  type Plan,
  type ProjectionResult,
  simulate,
  runMonteCarlo,
} from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inputMark } from "../src/features/chance/chance-memory";
import { chanceFor, useMcStore } from "../src/features/chance/mc-store";
import { checkInChance, planChance, runForVersion } from "../src/features/chance/plan-chance";
import { fiMetrics } from "../src/features/dashboard/dashboard-view";
import { auditPlan } from "../src/features/results/core-bridge";
import { datedByYear, milestoneWhen, resolvedByYear } from "../src/features/results/milestone-date";
import { localPartnerSummary } from "../src/features/summary/partner-summary-view";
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
let view: "simple" | "detailed" = "detailed";
vi.mock("../src/lib/view-mode", () => ({
  useViewMode: () => ({ mode: view, chosen: true, setMode: () => {} }),
}));
let analysis: Record<string, unknown> = {};
vi.mock("../src/features/results/use-analysis", () => ({ useAnalysis: () => analysis }));

const doc = createSampleDocument();
const plan = doc.plans.find((p) => p.isMain)!;
const input = buildSimulationInput(doc, plan.id);
const result = simulate(input);

function setAnalysis(d: GlideworthDocument, p: Plan, r: ProjectionResult) {
  analysis = {
    plan: p,
    doc: d,
    workspace: { doc: d, source: "sample" },
    input: buildSimulationInput(d, p.id),
    result: r,
    isLoading: false,
    error: null,
    basis: "real",
    index: undefined,
    f: makeFormatter({ locale: "en-US", currency: d.household.currency }, false),
  };
}

function wrap(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData<Workspace>(["workspace"], { doc, source: "sample" } as Workspace);
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

const fakeRun = (successRate: number): MonteCarloResult =>
  ({ successRate, trials: 1000, trialSummaries: [] }) as unknown as MonteCarloResult;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  view = "detailed";
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  act(() => useMcStore.setState({ byPlan: {} }));
});

describe("finding 10: the dashboard and Insights run the same audit", () => {
  it("passes the projection, so checks that need it (high early withdrawal rate) run", () => {
    const findings = auditPlan(input, result).value ?? [];
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((x) => /withdrawal rate/i.test(x.title))).toBe(true);
  });

  it("shows the projection-based finding under Things to check", async () => {
    setAnalysis(doc, plan, result);
    const { DashboardView } = await import("../src/features/dashboard/dashboard-view");
    wrap(<DashboardView />);
    const findings = auditPlan(input, result).value!;
    expect(await screen.findByText(new RegExp(findings[0]!.title.slice(0, 20)))).toBeTruthy();
    expect(screen.queryByText(/Nothing flagged/)).toBeNull();
  });
});

describe("finding 11: one chance of success for every page", () => {
  it("uses the run for this plan version, else the check-in's, else nothing", () => {
    const run = { result: fakeRun(0.37), planVersion: 4, example: false, at: 0 };
    expect(runForVersion(run, 4)).toBe(run);
    expect(runForVersion(run, 5)).toBeUndefined();
    expect(planChance(run, null)).toMatchObject({ sub: "run", rate: 0.37, trials: 1000 });
    expect(planChance(undefined, checkInChance({ planVersion: 4, successRate: 0.8 }, 4))).toEqual({
      sub: "checkin",
      rate: 0.8,
      trials: null,
      stale: false,
      updating: false,
    });
    expect(planChance(undefined, null)).toBeNull();
  });

  it("keeps example trials scoped to the household whose projection they use", async () => {
    setAnalysis(doc, plan, result);
    const { ChanceView } = await import("../src/features/chance/chance-page");
    wrap(<ChanceView />);
    fireEvent.click(await screen.findByRole("button", { name: "Preview with example data" }));
    const run = useMcStore.getState().byPlan[plan.id];
    expect(chanceFor(run, plan.version, inputMark(input), doc.household.id)?.example).toBe(true);
    expect(chanceFor(run, plan.version, "different", "other-household")).toBeUndefined();
  });

  it("shows the completed run's goal and sample after a direct Chance reload", async () => {
    setAnalysis(doc, plan, result);
    view = "simple";
    const settings = {
      ...plan.monteCarlo,
      trials: 100,
      seed: 17,
      success: { kind: "liquid-floor" as const, floor: 5000 },
    };
    const run = runMonteCarlo(input, settings);
    useMcStore.getState().put(plan.id, {
      result: run,
      settings,
      planVersion: plan.version,
      householdId: doc.household.id,
      householdMark: inputMark(input),
      example: false,
      at: 1,
    });
    useMcStore.setState({ byPlan: {} });
    try {
      const { ChanceView } = await import("../src/features/chance/chance-page");
      wrap(<ChanceView />);
      expect(
        await screen.findByText(/Keep liquid savings.*5,000.*Plan version.*100 trials.*Seed 17/),
      ).toBeTruthy();
      expect(screen.getByText(/Saved only in this tab/)).toBeTruthy();
      expect(screen.queryByText("No run yet")).toBeNull();
    } finally {
      sessionStorage.clear();
    }
  });

  it("Plan in brief quotes the run the dashboard shows", () => {
    const without = localPartnerSummary(input, result, null)!;
    expect(without.confidence.text).toMatch(/has not been worked out/);
    const s = localPartnerSummary(input, result, fakeRun(0.37))!;
    expect(s.confidence.successRate).toBe(0.37);
    expect(s.confidence.text).toContain("37%");
  });

  it("Plan in brief and the dashboard both show a run stored for the plan", async () => {
    setAnalysis(doc, plan, result);
    act(() =>
      useMcStore.getState().put(plan.id, {
        result: fakeRun(0.37),
        planVersion: plan.version,
        example: false,
        at: 1,
        householdMark: inputMark(input),
      }),
    );
    const { PartnerSummaryView } = await import("../src/features/summary/partner-summary-view");
    wrap(<PartnerSummaryView />);
    expect(await screen.findByText(/in 37% of 1,?000 simulated futures/)).toBeTruthy();
    expect(screen.queryByText(/has not been worked out/)).toBeNull();
    cleanup();
    const { DashboardView } = await import("../src/features/dashboard/dashboard-view");
    wrap(<DashboardView />);
    expect((await screen.findAllByText("37%")).length).toBeGreaterThan(0);
  });

  it("Plan in brief also lists the audit's findings, as the dashboard does", () => {
    const s = localPartnerSummary(input, result, null)!;
    const findings = auditPlan(input, result).value!;
    expect(s.risks.some((r) => r.id === `audit.${findings[0]!.code}`)).toBe(true);
  });
});

describe("finding 12: milestones set on a figure are dated by year", () => {
  const mortgage = plan.milestones.find((m) =>
    m.criteria.some((c) => c.kind === "metric" && c.metric.kind === "loanBalance"),
  )!;
  const res = result.milestones.find((m) => m.milestoneId === mortgage.id)!;

  it("the engine dates the mortgage payoff to the year's last month by convention", () => {
    expect(res.via).toBe("metric");
    expect(res.month).toBe("2045-12");
  });

  it("is written as the year, which the loan's own schedule (Oct 2045) agrees with", () => {
    expect(datedByYear(mortgage)).toBe(true);
    expect(resolvedByYear(res, mortgage)).toBe(true);
    expect(milestoneWhen(res.month!, resolvedByYear(res), "en-US")).toBe("2045");
  });

  it("keeps the month for a milestone set on an age", () => {
    const retire = plan.milestones.find((m) => m.kind === "retirement")!;
    const r = result.milestones.find((m) => m.milestoneId === retire.id)!;
    expect(datedByYear(retire)).toBe(false);
    expect(milestoneWhen(r.month!, resolvedByYear(r, retire), "en-US")).toBe("Mar 2041");
  });

  it("an 'any' of an age or a figure can be met on the age's month", () => {
    expect(
      datedByYear({
        combinator: "any",
        criteria: [mortgage.criteria[0]!, { kind: "age", personId: "p", age: 60, when: "at" }],
      }),
    ).toBe(false);
  });
});

describe("finding 16: the Retirement tile finds retirement by kind", () => {
  /** The sample with its retirement milestone given another id and name, as an import would. */
  function renamed(): { d: GlideworthDocument; p: Plan } {
    const json = JSON.stringify(doc)
      .replaceAll('"ms-retire"', '"milestone-7"')
      .replaceAll('"name":"Retirement"', '"name":"Stop work"');
    const d = JSON.parse(json) as GlideworthDocument;
    return { d, p: d.plans.find((x) => x.isMain)! };
  }

  it("still knows the retirement month after a rename", () => {
    const { d, p } = renamed();
    expect(p.milestones.some((m) => /retire/i.test(m.name) || m.id === "ms-retire")).toBe(false);
    const r = simulate(buildSimulationInput(d, p.id));
    const fi = fiMetrics(r, p, d.household.people);
    expect(fi.retireMonth).toBe(fiMetrics(result, plan, doc.household.people).retireMonth);
    expect(fi.retireMonth).toBe("2041-03");
  });

  it("uses the primary person's retirement, not a partner's that comes first", () => {
    const partner = doc.household.people.find((x) => x.role !== "primary")!;
    const early: Plan = {
      ...plan,
      milestones: [
        {
          ...plan.milestones.find((m) => m.kind === "retirement")!,
          id: "ms-partner-retire",
          name: "Partner retires",
          personId: partner.id,
          criteria: [{ kind: "date", date: "2030-01", when: "at" }],
        },
        ...plan.milestones,
      ],
    };
    const d = { ...doc, plans: doc.plans.map((x) => (x.id === plan.id ? early : x)) };
    const r = simulate(buildSimulationInput(d, plan.id));
    expect(fiMetrics(r, early, doc.household.people).retireMonth).toBe("2041-03");
  });
});
