import { buildSimulationInput, diffPlans, simulate } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import {
  compareMetrics,
  defaultCompareIds,
  tradeoff,
  workSummary,
} from "../src/features/compare/compare-model";

import { describe, expect, it } from "vitest";

const plans = [{ id: "parent" }, { id: "other" }, { id: "branch", parentPlanId: "parent" }];

describe("compare opens with the parent as the baseline", () => {
  it("puts the parent first when the active plan is a branch", () => {
    // The branch is listed first, which used to make it the baseline.
    expect(
      defaultCompareIds([{ id: "branch", parentPlanId: "parent" }, { id: "parent" }], "branch", []),
    ).toEqual(["parent", "branch"]);
  });

  it("keeps the active plan as the baseline when it has no parent", () => {
    expect(defaultCompareIds(plans, "parent", [])).toEqual(["parent", "other"]);
  });

  it("keeps an explicit pair, such as a what-if sent from Insights", () => {
    expect(defaultCompareIds([...plans, { id: "whatif" }], "branch", ["branch", "whatif"])).toEqual(
      ["branch", "whatif"],
    );
  });
});

it("describes adding, editing and removing a part-time range without JSON or IDs", () => {
  const doc = createSampleDocument();
  const plan = doc.plans[0]!;
  plan.income[0]!.amount.value = 90000;
  const copy = structuredClone(plan);
  const pay = copy.income[0]!;
  pay.partTime = {
    range: {
      start: { kind: "date", date: "2028-01", offsetMonths: 0 },
      end: { kind: "date", date: "2048-01", offsetMonths: 0 },
      endInclusive: false,
    },
    share: 2 / 3,
  };
  const describePay = (a: typeof plan, b: typeof plan) =>
    diffPlans(a, b, { currency: "USD", locale: "en-US", people: { "p-jordan": "Jordan" } })
      .changes.map((c) => c.description)
      .join(" ");
  expect(describePay(plan, copy)).toContain("2028–2047");
  expect(describePay(plan, copy)).toMatch(/\$90,000.*→.*\$60,000/);
  expect(describePay(copy, plan)).toMatch(/\$60,000.*→.*\$90,000/);
  const edited = structuredClone(copy);
  edited.income[0]!.partTime!.share = 0.5;
  edited.income[0]!.partTime!.range.end = {
    kind: "age",
    personId: "p-jordan",
    age: 62,
    offsetMonths: 0,
  };
  expect(describePay(copy, edited)).toMatch(/\$60,000.*→.*\$45,000.*Jordan/);
  expect(describePay(copy, edited)).not.toMatch(/p-jordan|partTime|0\.666|[{}]/);
});

it("distinguishes the primary milestone from the last pay for each earner", () => {
  const doc = createSampleDocument();
  const plan = doc.plans[0]!;
  plan.milestones[0]!.criteria = [{ kind: "date", date: "2028-01", when: "at" }];
  plan.income[1]!.range.end = { kind: "date", date: "2033-01", offsetMonths: 0 };
  const r = simulate(buildSimulationInput(doc, plan.id));
  expect(r.summary.retirementYear).toBe(2028);
  expect(workSummary(r, doc.household.people, false)).toContain("Avery 2027, Jordan 2032");
  expect(workSummary(r, doc.household.people, false)).toContain("No household earnings from 2033");
  expect(workSummary(r, doc.household.people, true)).not.toMatch(/Avery|Jordan/);
});

it("leads with a later gap even when lifetime unmet spending rises and ending wealth ties", () => {
  const doc = createSampleDocument();
  const metrics = compareMetrics(simulate(buildSimulationInput(doc, doc.plans[0]!.id)));
  const a = {
    ...metrics,
    firstShortfallYear: 2041,
    totalShortfallReal: 711900,
    endAccessibleReal: 10000,
  };
  const b = { ...a, firstShortfallYear: 2049, totalShortfallReal: 735600, endAccessibleReal: 8000 };
  expect(tradeoff(a, b, String)).toMatch(/2041.*2049.*23700 more.*2000 less/);
  expect(tradeoff(b, a, String)).toMatch(/2049.*2041.*23700 less.*2000 more/);
});

it("counts only open withdrawable accounts at the closing price index and shows the actual rate year", () => {
  const doc = createSampleDocument();
  const r = simulate(buildSimulationInput(doc, doc.plans[0]!.id));
  const last = r.periods.at(-1)!;
  last.priceIndex = 2;
  const account = last.accounts[0]!;
  last.accounts = [
    { ...account, open: true, withdrawable: true, closing: 10000 },
    { ...account, open: false, withdrawable: true, closing: 3000 },
    { ...account, open: true, withdrawable: false, closing: 5000 },
  ];
  expect(compareMetrics(r).endAccessibleReal).toBe(5000);
  const first = r.periods.find((p) => p.year === r.summary.retirementYear! + 1)!;
  for (const p of r.periods) p.totals.withdrawalRate = p.year === first.year ? 0.04 : 0;
  expect(compareMetrics(r)).toMatchObject({
    firstWithdrawalRate: 0.04,
    firstWithdrawalYear: first.year,
  });
});
