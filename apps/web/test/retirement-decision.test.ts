import {
  buildSimulationInput,
  type PeriodResult,
  runMonteCarlo,
  simulate,
  SimulationInput,
} from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { describe, expect, it } from "vitest";
import {
  type Comparison,
  compareRetirement,
  spendingOutcome,
} from "../src/features/dashboard/decision/compare";
import { decisionOptions, optionInput } from "../src/features/dashboard/decision/options";

function sample() {
  const doc = createSampleDocument();
  return buildSimulationInput(doc, doc.plans[0]!.id);
}

function options(input: SimulationInput) {
  const result = decisionOptions(input, simulate(input));
  if (typeof result === "string") throw new Error(result);
  return result;
}

// Six years, flat prices, no tax or investment return. Work pays 24,000 a year, bills cost 12,000.
// With two years of work, 36,000 + 48,000 - 72,000 leaves 12,000 for 48 months. With three,
// 36,000 + 72,000 - 72,000 leaves 36,000 for 36 months. The difference is 750, not 1,000.
function cashPlan() {
  const { household, plan } = sample();
  const owner = household.people[0]!.id;
  return SimulationInput.parse({
    household,
    finances: {
      asOf: "2026-01",
      accounts: [{ id: "savings", name: "Cash", type: "cash", owner, balance: 36_000 }],
    },
    plan: {
      id: plan.id,
      name: plan.name,
      householdId: household.id,
      milestones: [
        {
          id: "stop",
          name: "Stop",
          kind: "retirement",
          criteria: [{ kind: "date", date: "2028-01" }],
        },
      ],
      income: [
        {
          id: "job",
          owner,
          type: "salary",
          name: "Job",
          amount: { value: 24_000 },
          frequency: "yearly",
          range: { start: { kind: "planStart" }, end: { kind: "milestone", milestoneId: "stop" } },
        },
      ],
      expenses: [
        {
          id: "food",
          owner,
          type: "living",
          name: "Food",
          amount: { value: 1_000 },
          frequency: "monthly",
          range: { start: { kind: "planStart" }, end: { kind: "planEnd" } },
        },
      ],
      assumptions: {
        maxYears: 6,
        cashReturn: { kind: "fixed", rate: 0 },
        inflation: { kind: "fixed", rate: 0 },
      },
      tax: { mode: "flat", flat: { ordinary: 0, capitalGains: 0, dividends: 0, local: 0 } },
      monteCarlo: {
        method: "normal",
        seed: 92,
        vary: { inflation: false },
        success: { kind: "liquid-floor", floor: 100_000 },
      },
    },
  });
}

async function compare(input: SimulationInput) {
  let comparison!: Comparison;
  const spending = await compareRetirement(
    input,
    () => {},
    (c) => {
      comparison = c;
    },
  );
  return { ...comparison, spending };
}

describe("one more year of work", () => {
  it("measures extra retirement-only spending above existing room at the same funding rate", async () => {
    const input = cashPlan();
    const original = structuredClone(input);
    const c = await compare(input);
    expect(c.rows.map((r) => [r.choice, r.month, r.funded, r.medianEnd])).toEqual([
      ["earlier", "2027-01", 0, 0],
      ["planned", "2028-01", 100, 12_000],
      ["later", "2029-01", 100, 36_000],
    ]);
    expect(c.cuts).toBeNull();
    expect(c.notes.join(" ")).toContain("No optional retirement costs");
    expect(c.rows[0]!.essentialsShortInWeakMarkets).toBe(20);
    const s = c.spending;
    if ("reason" in s) throw new Error(s.reason);
    expect(s.target).toBe(1);
    expect(s.uncertainty).toBeLessThan(8);
    expect(Math.abs(s.planned - 250)).toBeLessThanOrEqual(s.uncertainty);
    expect(Math.abs(s.later - s.planned - 750)).toBeLessThanOrEqual(s.uncertainty);
    expect(input).toEqual(original);
  });

  it("runs all options on the same seeded history as core, including a real flexible-spending cut", async () => {
    const input = sample();
    // This much spending makes even the original plan run short, so no extra spending is quoted.
    input.plan.assumptions.maxYears = 23;
    input.plan.monteCarlo.seed = 56;
    input.plan.expenses[0]!.amount.value *= 5;
    const c = await compare(input);
    expect(c.seed).toBe(56);
    expect(c.rows.map((r) => r.month)).toEqual(["2040-03", "2041-03", "2042-03", "2041-03"]);
    expect(c.flexStart).toBe("2042-01");
    expect(c.spending).toMatchObject({ reason: expect.stringContaining("every scenario") });
    expect(c.rows[1]!.essentialsShort).toBe(100);
    expect(c.cuts?.affected).toBeGreaterThan(0);
    expect(c.cuts?.medianMonthly).toBeCloseTo(225);
  });

  it("uses core’s actual sequential windows, including the same returns and partial years", async () => {
    const input = sample();
    input.plan.monteCarlo.method = "historical-sequential";
    input.plan.monteCarlo.dataset = "uk-1983";
    input.plan.assumptions.maxYears = 34;
    input.plan.expenses[0]!.amount.value *= 1.7;
    const c = await compare(input);
    expect(c.scenarios).toBeLessThan(100);
    for (const row of c.rows) {
      const ref = runMonteCarlo(
        optionInput(input, row),
        { ...input.plan.monteCarlo, trials: c.scenarios },
        { metrics: [] },
      );
      expect(c.scenarios).toBe(ref.trials);
      expect(row.funded).toBe(ref.trialSummaries.filter((t) => t.success).length);
      const ends = ref.trialSummaries.map((t) => t.endLiquidNetWorthReal!).sort((a, b) => a - b);
      const middle = Math.floor(ends.length / 2);
      expect(row.medianEnd).toBeCloseTo(
        ends.length % 2 ? ends[middle]! : (ends[middle - 1]! + ends[middle]!) / 2,
      );
    }
  });

  it("warns when all modeled retirement costs are discretionary", () => {
    const input = cashPlan();
    input.plan.expenses[0]!.spendingType = "discretionary";
    expect(options(input).notes.join(" ")).toContain("No retirement costs are marked essential");
  });

  it("moves the actual milestone by 12 months and leaves unrelated fixed dates alone", () => {
    const input = sample();
    const { options: variants, workIds } = options(input);
    const after = optionInput(
      input,
      variants.find((r) => r.choice === "later")!,
    );
    expect(workIds).toHaveLength(2);
    expect(after.plan.milestones[0]!.criteria[0]).toMatchObject({ kind: "age", age: 58 });
    expect(after.plan.income).toEqual(input.plan.income);
    expect(after.plan.expenses).toEqual(input.plan.expenses);
    expect(after.plan.flows).toEqual(input.plan.flows);
    const flex = optionInput(
      input,
      variants.find((r) => r.choice === "flex")!,
    );
    expect(flex.plan.flexSpending).toMatchObject({
      enabled: true,
      scope: "discretionary",
      window: { start: { milestoneId: "ms-retire", offsetMonths: 10 } },
    });
    expect(flex.plan.milestones).toEqual(input.plan.milestones);
  });

  it("uses snapshot dates, excludes an earlier date before the plan, and rejects a date already reached", () => {
    const input = cashPlan();
    input.plan.startingConditions = {
      kind: "snapshot",
      finances: { ...input.finances, asOf: "2027-05" },
    };
    expect(options(input).options.map((r) => r.choice)).toEqual(["planned", "later"]);
    input.plan.startingConditions.finances.asOf = "2028-05";
    expect(() => options(input)).toThrow(/after the plan starts/);
  });

  it("doesn’t replace conditional retirement, invent extra pay, or silently override an active strategy", () => {
    const input = sample();
    input.plan.milestones[0]!.criteria.push(
      input.plan.milestones.find((m) => m.kind === "financial-independence")!.criteria[0]!,
    );
    expect(() => options(input)).toThrow(/conditional/);
    const unlinked = cashPlan();
    unlinked.plan.income[0]!.range.end = { kind: "date", date: "2028-01", offsetMonths: 0 };
    expect(() => options(unlinked)).toThrow(/Link the end of your pay/);
    const flexible = cashPlan();
    flexible.plan.flexSpending.enabled = true;
    expect(() => options(flexible)).toThrow(/already adjusts spending/);
  });
});

describe("spending cuts versus unpaid bills", () => {
  it("deflates cuts as flows, counts partial years, and separates repeated cuts from a continuous stretch", () => {
    const { plan } = sample();
    const period = (months: number, cut: boolean, paid: number) =>
      ({
        months,
        priceIndexStart: 2,
        priceIndex: 2.5,
        expenses: [
          {
            sourceId: "exp-car",
            spendingType: "hybrid",
            requested: cut ? 176 : 200,
            funded: paid,
            flexCut: cut ? 0.12 : undefined,
          },
        ],
      }) as PeriodResult;
    // The optional share is 40%. A 30% cut removes 24 of 200 and leaves 120 essential.
    const periods = [
      period(6, true, 120),
      period(12, true, 176),
      period(12, false, 120),
      period(12, true, 176),
    ];
    expect(spendingOutcome(periods, plan)).toEqual({
      cut: 36,
      months: 30,
      longest: 18,
      essentialsShort: false,
    });
    expect(spendingOutcome([period(12, true, 119)], plan).essentialsShort).toBe(true);
    expect(spendingOutcome([period(12, false, 0)], plan)).toMatchObject({
      cut: 0,
      months: 0,
      essentialsShort: true,
    });
  });
});
