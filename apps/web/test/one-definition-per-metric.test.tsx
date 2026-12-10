/**
 * One definition per headline metric (bug hunt 2026-12-10, findings 14, 18 and 20): every page that
 * shows spending, the withdrawal rate or the savings rate reads it from the core function, so the
 * same plan shows the same number on the dashboard, Compare, Plan in brief, Results and Cash flow.
 */
import {
  buildSimulationInput,
  firstFullRetirementIndex,
  loanPaymentsIn,
  type ProjectionResult,
  retirementWithdrawalRate,
  savingsRateOver,
  savingsRateWhileWorking,
  simulate,
  spendingIn,
} from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { describe, expect, it, vi } from "vitest";
import { spendingTiles } from "../src/features/cashflow/sankey";
import { compareMetrics } from "../src/features/compare/compare-model";
import { fiMetrics } from "../src/features/dashboard/dashboard-view";
import { buildEntityIndex } from "../src/features/results/model";
import { yearNarrative } from "../src/features/results/narrative";
import { localPartnerSummary } from "../src/features/summary/partner-summary-view";
import { firstFullYear } from "../src/lib/money";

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

const doc = createSampleDocument();
const plan = doc.plans.find((p) => p.isMain)!;
const input = buildSimulationInput(doc, plan.id);
const result: ProjectionResult = simulate(input);
const index = buildEntityIndex(doc, plan);
const money = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

describe("spending", () => {
  it("the sample household has a mortgage, so loan payments are part of its spending", () => {
    const fy = result.periods[firstFullYear(result)!]!;
    expect(loanPaymentsIn(fy)).toBeGreaterThan(1000);
  });

  it("dashboard, Plan in brief, Results and Cash flow show the core figure", () => {
    const fy = firstFullYear(result)!;
    const fi = fiMetrics(result, plan, doc.household.people);
    expect(fi.spendingReal).toBe(spendingIn(result.periods[fy]!, "real"));
    expect(fi.spendingNominal).toBe(spendingIn(result.periods[fy]!, "nominal"));

    const brief = localPartnerSummary(input, result, null)!;
    const ri = firstFullRetirementIndex(result)!;
    expect(brief.spending.text).toContain(String(result.periods[ri]!.year));
    expect(brief.spending.yearly).toBe(spendingIn(result.periods[ri]!, "real"));

    for (const i of [fy, ri]) {
      const p = result.periods[i]!;
      const story = yearNarrative(result, i, "real", index, money, pct);
      expect(story[0]!.text).toContain(`spent ${money(spendingIn(p, "real"))}`);
      const tiles = spendingTiles(result, i, i, "real");
      expect(tiles.spending).toBeCloseTo(spendingIn(p, "real"), 6);
      expect(tiles.loans).toBeCloseTo(loanPaymentsIn(p, "real"), 6);
    }

    const all = spendingTiles(result, 0, result.periods.length - 1, "real");
    const lifetime = result.periods.reduce((s, p) => s + spendingIn(p, "real"), 0);
    expect(all.spending).toBeCloseTo(lifetime, 4);
    expect(compareMetrics(result).lifetimeSpendingReal).toBeCloseTo(lifetime, 4);
  });
});

describe("withdrawal rate", () => {
  it("dashboard and Compare show the same rate: the first full year of retirement", () => {
    const wr = retirementWithdrawalRate(result)!;
    expect(wr.rate).toBeGreaterThan(0);
    const fi = fiMetrics(result, plan, doc.household.people);
    expect(fi.firstWithdrawalRate).toBe(wr.rate);
    expect(fi.withdrawalRateYear).toBe(wr.year);
    expect(compareMetrics(result).firstWithdrawalRate).toBe(wr.rate);
  });

  it("the year detail quotes that year's rate", () => {
    const wr = retirementWithdrawalRate(result)!;
    const story = yearNarrative(result, wr.periodIndex, "real", index, money, pct);
    expect(story.some((l) => l.text.includes(`withdrawal rate of ${pct(wr.rate)}`))).toBe(true);
  });
});

describe("savings rate", () => {
  it("Compare shows the working-years rate; the dashboard's 'now' is the first full year's, as Cash flow", () => {
    expect(compareMetrics(result).workingSavingsRate).toBe(savingsRateWhileWorking(result));
    const fi = fiMetrics(result, plan, doc.household.people);
    const fy = result.periods[firstFullYear(result)!]!;
    expect(fi.savingsRate).toBe(fy.totals.savingsRate);
    expect(savingsRateOver([fy])).toBeCloseTo(fy.totals.savingsRate!, 12);
  });
});
