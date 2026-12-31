/**
 * Financial independence: the date work becomes optional (bug hunt 2026-12-10, finding 13). The sample
 * never reaches "25× spending" but is fully funded, because benefits carry part of its spending; the
 * dashboard said "Never reaches 25× spending" beside "Fully funded". One definition now: the earlier
 * of the plan's FI target and the month earned income stops with the money lasting to the end.
 */
import { describe, expect, it } from "vitest";
import {
  applyPlanPatch,
  buildSimulationInput,
  financialIndependence,
  fiYearOf,
  type Plan,
  type SimulationInput,
  simulate,
} from "../src/index.js";
import {
  createSampleDocument,
  createUkSampleDocument,
  SAMPLE_PLAN_ID,
  UK_SAMPLE_PLAN_ID,
} from "../src/samples/index.js";

const doc = createSampleDocument();
const base = buildSimulationInput(doc, SAMPLE_PLAN_ID);
const people = doc.household.people;

const run = (plan: Plan, extra: Partial<SimulationInput["options"]> = {}) =>
  simulate({ ...base, plan, options: { ...base.options, ...extra } });
const fiOf = (plan: Plan, extra: Partial<SimulationInput["options"]> = {}) =>
  financialIndependence(run(plan, extra), { milestones: plan.milestones, people });

/** Salaries run to the end of the plan (work never stops) and the FI target is out of reach. */
const worksToEnd = (plan: Plan): Plan => ({
  ...applyPlanPatch(plan, [
    { op: "replace", path: "/milestones/[id=ms-fi]/criteria/0/threshold/multiple", value: 1000 },
  ]),
  income: plan.income.map((i) =>
    i.type === "salary"
      ? { ...i, range: { ...i.range, end: { kind: "planEnd", offsetMonths: 0 } } }
      : i,
  ),
});

/** Every expense tripled: the money runs short after work stops. */
const overspends = (plan: Plan): Plan => ({
  ...plan,
  expenses: plan.expenses.map((e) =>
    "value" in e.amount ? { ...e, amount: { ...e.amount, value: e.amount.value * 3 } } : e,
  ),
});

describe("financialIndependence", () => {
  it("a fully funded sample whose pot never reaches 25× spending is independent when work stops, never 'never'", () => {
    const r = run(base.plan);
    expect(r.summary.success).toBe(true);
    expect(r.milestones.find((m) => m.milestoneId === "ms-fi")?.status).toBe("never");
    const fi = financialIndependence(r, { milestones: base.plan.milestones, people });
    expect(fi).toMatchObject({
      status: "reached",
      via: "work-stops",
      month: "2041-03",
      year: 2041,
      byYear: false,
      atStart: false,
      notReachedReason: null,
    });
    expect(fi.explanation).not.toMatch(/never/i);
  });

  it("is at the latest the retirement date for every funded sample", () => {
    for (const [d, id] of [
      [createSampleDocument(), SAMPLE_PLAN_ID],
      [createUkSampleDocument(), UK_SAMPLE_PLAN_ID],
    ] as const) {
      const input = buildSimulationInput(d, id);
      const r = simulate(input);
      expect(r.summary.success).toBe(true);
      const fi = financialIndependence(r, {
        milestones: input.plan.milestones,
        people: d.household.people,
      });
      expect(fi.status).toBe("reached");
      expect(fi.year!).toBeLessThanOrEqual(r.summary.retirementYear!);
    }
  });

  it("takes the plan's FI target when savings reach it before work stops", () => {
    const plan = applyPlanPatch(base.plan, [
      { op: "replace", path: "/milestones/[id=ms-fi]/criteria/0/threshold/multiple", value: 12 },
    ]);
    const r = run(plan);
    const target = r.milestones.find((m) => m.milestoneId === "ms-fi")!;
    expect(target.status).toBe("reached");
    expect(target.month! < "2041-03").toBe(true);
    const fi = financialIndependence(r, { milestones: plan.milestones, people });
    expect(fi).toMatchObject({
      status: "reached",
      via: "target",
      month: target.month,
      byYear: true,
    });
  });

  it("is not reached, with the reason, when work runs to the end of the plan", () => {
    const fi = fiOf(worksToEnd(base.plan));
    expect(fi.status).toBe("not-reached");
    expect(fi.year).toBeNull();
    expect(fi.notReachedReason).toMatch(/^Work continues to \d{4}$/);
  });

  it("is not reached, with the year, when money runs short after work stops", () => {
    const plan = overspends(base.plan);
    const r = run(plan);
    expect(r.summary.success).toBe(false);
    const fi = financialIndependence(r, { milestones: plan.milestones, people });
    expect(fi.status).toBe("not-reached");
    expect(fi.notReachedReason).toBe(`Money runs short in ${r.summary.firstShortfallYear}`);
    expect(r.periods.some((p) => p.status === "shortfall" && p.totals.spending === 0)).toBe(true);
    for (const result of [r, run(plan, { lean: true })]) {
      expect(result.milestones.find((m) => m.milestoneId === "ms-fi")?.status).toBe("never");
      expect(result.periods.some((p) => p.milestonesReached.includes("ms-fi"))).toBe(false);
    }
  });

  it("keeps custom paid-spending triggers and genuine zero-cost periods", () => {
    const plan = overspends(base.plan);
    const target = plan.milestones.find((m) => m.id === "ms-fi")!;
    const custom = run({
      ...plan,
      milestones: [
        ...plan.milestones,
        { ...target, id: "custom", kind: "custom", name: "Paid spending test" },
      ],
    });
    expect(custom.milestones.find((m) => m.milestoneId === "custom")?.status).toBe("reached");
    const free = simulate({
      ...base,
      finances: { ...base.finances, realAssets: [], debts: [] },
      plan: { ...base.plan, expenses: [] },
    });
    expect(free.periods.some((p) => p.totals.expenses === 0 && p.status === "ok")).toBe(true);
    expect(free.milestones.find((m) => m.milestoneId === "ms-fi")?.status).toBe("reached");
  });

  it("gives the same date from a lean run (no per-period income lines)", () => {
    const full = fiOf(base.plan);
    const lean = fiOf(base.plan, { lean: true, trace: "off" });
    expect(lean).toEqual(full);
    expect(fiOf(worksToEnd(base.plan), { lean: true, trace: "off" }).status).toBe("not-reached");
  });

  it("dates work by the year after the last salary when the retirement month is unknown", () => {
    const fi = financialIndependence(run(base.plan));
    expect(fi).toMatchObject({ via: "work-stops", year: 2042, month: "2042-01", byYear: true });
  });
});

describe("fiYearOf (check-ins)", () => {
  it("reads the same definition", () => {
    expect(fiYearOf(run(base.plan), base.plan, people)).toBe(2041);
  });

  it("no longer reports the retirement year for a plan that runs short", () => {
    const plan = overspends(base.plan);
    const r = run(plan);
    expect(r.summary.retirementYear).toBe(2041);
    expect(fiYearOf(r, plan, people)).toBeNull();
  });
});
