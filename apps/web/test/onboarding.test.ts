import { reviewItems } from "../src/features/dashboard/assumption-review";
import { buildSimulationInput, GlideworthDocument, simulate } from "@glideworth/core";
import { describe, expect, it } from "vitest";
import {
  buildSetupDocument,
  defaultAnswers,
  pensionSummary,
  type SetupAnswers,
  suggestedAccounts,
  validateAnswers,
} from "../src/features/onboarding/build-document";

const NOW = new Date(Date.UTC(2026, 10, 15));

function answers(over: Partial<SetupAnswers> = {}): SetupAnswers {
  return {
    ...defaultAnswers("GB", NOW),
    you: { name: "Robin", birthMonth: "1985-04" },
    accounts: [
      { key: "a", type: "savings", name: "Rainy day", balance: 12_000, owner: "me" },
      { key: "b", type: "uk-isa", name: "ISA", balance: 40_000, owner: "me" },
      { key: "c", type: "uk-workplace-pension", name: "Pension", balance: 85_000, owner: "me" },
    ],
    salary: { me: 52_000, partner: 0 },
    spending: { essential: 2_100, discretionary: 400, frequency: "monthly" },
    retirementAge: 60,
    lifeExpectancy: 93,
    planName: "Retire at 60",
    ...over,
  };
}

describe("guided setup → document", () => {
  it("never updates the seeded plan or a previous setup in place", () => {
    const first = buildSetupDocument(answers(), { now: NOW });
    const second = buildSetupDocument(answers(), { now: NOW });
    expect(first.plans[0]!.id).not.toBe("plan-main");
    expect(second.plans[0]!.id).not.toBe(first.plans[0]!.id);
  });

  it("builds a valid document with one main plan that simulates", () => {
    const doc = buildSetupDocument(answers(), { now: NOW });
    expect(GlideworthDocument.safeParse(doc).success).toBe(true);
    expect(doc.finances.asOf).toBe("2026-11");
    expect(doc.household.currency).toBe("GBP");
    expect(doc.finances.accounts.map((a) => a.balance)).toEqual([12_000, 40_000, 85_000]);
    expect(doc.plans).toHaveLength(1);
    const plan = doc.plans[0]!;
    expect(plan.isMain).toBe(true);
    expect(plan.name).toBe("Retire at 60");
    const salary = plan.income.find((i) => i.type === "salary");
    expect(salary?.amount.value).toBe(52_000);
    expect(plan.expenses.map((e) => [e.amount.value, e.frequency])).toEqual([
      [2_100, "monthly"],
      [400, "monthly"],
    ]);
    const retire = plan.milestones.find((m) => m.id === "ms-retire");
    expect(retire?.criteria[0]).toMatchObject({ kind: "age", age: 60 });
    expect(doc.settings.onboarding.completed).toBe(true);
    // A UK household gets the GB default market history (US 1928-2025; see defaultsForCountry).
    expect(plan.monteCarlo.dataset).toBe("us-1928");
    // ...and is taxed with the UK rules (personal allowance, bands, NI), not a flat 20% on everything.
    expect(plan.tax.mode).toBe("estimate");
    const strict = simulate(buildSimulationInput(doc, plan.id, { trace: "off" }));
    const year = strict.periods.find((p) => p.months === 12)!;
    expect(year.taxes.lines.some((l) => l.jurisdictionId === "uk")).toBe(true);
    // Every flow points at an account that exists.
    const ids = new Set(doc.finances.accounts.map((a) => a.id));
    for (const f of plan.flows)
      if (f.kind === "contribution") expect(ids.has(f.accountId)).toBe(true);
    const result = simulate(buildSimulationInput(doc, plan.id, { strict: false, trace: "off" }));
    expect(result.periods.length).toBeGreaterThan(30);
  });

  it("starts the UK State Pension at each person's own State Pension age, not a flat 67", () => {
    // Production QA: born January 1980 (State Pension age 68 under the Pensions Act 2007) started at 67.
    const doc = buildSetupDocument(
      answers({
        includeStatePension: true,
        you: { name: "Robin", birthMonth: "1980-01" },
        partner: { name: "Kim", birthMonth: "1960-08" },
      }),
      { now: NOW },
    );
    const starts = Object.fromEntries(
      doc.plans[0]!.income.filter((i) => i.type === "state-pension").map((i) => [
        i.owner,
        i.range.start.kind === "age" ? i.range.start.age : null,
      ]),
    );
    const [me, partner] = doc.household.people;
    expect(starts[me!.id]).toBe(68);
    // Born August 1960: 66 years and 5 months.
    expect(starts[partner!.id]).toBeCloseTo(66 + 5 / 12, 6);
  });

  it("supports couples with joint and partner-owned accounts", () => {
    const doc = buildSetupDocument(
      answers({
        partner: { name: "Sam", birthMonth: "1987-09" },
        salary: { me: 52_000, partner: 38_000 },
        accounts: [
          { key: "a", type: "savings", name: "Joint savings", balance: 9_000, owner: "joint" },
          { key: "b", type: "uk-sipp", name: "Sam SIPP", balance: 30_000, owner: "partner" },
        ],
      }),
      { now: NOW },
    );
    expect(doc.household.planningMode).toBe("couple");
    expect(doc.finances.accounts.map((a) => a.owner)).toEqual(["joint", "p-partner"]);
    const salaries = doc.plans[0]!.income.filter((i) => i.type === "salary");
    expect(salaries.map((s) => s.amount.value).sort()).toEqual([38_000, 52_000]);
  });

  it("drops zero salaries and empty spending lines", () => {
    const doc = buildSetupDocument(
      answers({
        salary: { me: 0, partner: 0 },
        spending: { essential: 30_000, discretionary: 0, frequency: "yearly" },
      }),
      { now: NOW },
    );
    const plan = doc.plans[0]!;
    expect(plan.income.some((i) => i.type === "salary")).toBe(false);
    expect(plan.expenses).toHaveLength(1);
  });

  it("validates the answers with human messages", () => {
    const e = validateAnswers(
      { ...answers(), you: { name: "", birthMonth: "2020-01" }, lifeExpectancy: 50 },
      NOW,
    );
    expect(Object.keys(e).sort()).toEqual(["lifeExpectancy", "you.birthMonth", "you.name"]);
    expect(validateAnswers(answers(), NOW)).toEqual({});
  });

  it("suggests country-native accounts", () => {
    expect(suggestedAccounts("GB").map((a) => a.type)).toContain("uk-isa");
    expect(suggestedAccounts("US").map((a) => a.type)).toContain("401k");
    expect(suggestedAccounts("ZZ").every((a) => a.type)).toBe(true);
  });
});

describe("starter plan commitments", () => {
  it("does not fund absent accounts or make an unrequested pension contribution", () => {
    const a = answers({
      ...defaultAnswers("US", NOW),
      region: "WA",
      you: { name: "Alex", birthMonth: "1982-01" },
      salary: { me: 100000, partner: 0 },
      spending: { essential: 62000, discretionary: 0, frequency: "yearly" },
    });
    a.accounts[1]!.balance = 95000;
    const doc = buildSetupDocument(a, { now: NOW });
    expect(doc.finances.accounts.map((x) => x.type)).toEqual(["savings", "401k"]);
    expect(doc.plans[0]!.flows).toEqual([]);
    const year = simulate(buildSimulationInput(doc, doc.plans[0]!.id)).periods.find(
      (p) => p.months === 12,
    )!;
    expect(year.accounts.find((x) => x.category === "cash")!.closing).toBeGreaterThan(0);
    expect(year.accounts.find((x) => x.category === "tax-deferred")!.contributions).toBe(0);
  });

  it.each([
    [2100, "monthly", 12600],
    [62000, "yearly", 31000],
  ] as const)(
    "uses six months of %s %s essentials only when chosen",
    (essential, frequency, value) => {
      const doc = buildSetupDocument(
        answers({
          spending: { essential, frequency, discretionary: 500 },
          useSavingsSuggestions: true,
        }),
        { now: NOW },
      );
      const plan = doc.plans[0]!;
      expect(
        plan.flows.find((f) => f.kind === "contribution" && f.strategy.kind === "target"),
      ).toMatchObject({ strategy: { target: { value, basis: "real" } } });
    },
  );

  it("keeps an explicitly included empty investment account without funding it", () => {
    const a = answers();
    a.accounts[1] = { ...a.accounts[1]!, balance: 0, includeEmpty: true };
    const doc = buildSetupDocument(a, { now: NOW });
    expect(doc.finances.accounts.map((a) => a.type)).toContain("uk-isa");
    expect(doc.plans[0]!.flows).toEqual([]);
  });

  it("ends the partner's pay at their own age, independently of the primary milestone", () => {
    const a = answers({
      partner: { name: "Sam", birthMonth: "1971-01" },
      you: { name: "Jo", birthMonth: "1966-01" },
      retirementAge: 62,
      partnerRetirementAge: 62,
      salary: { me: 95000, partner: 70000 },
      includeStatePension: false,
    });
    const doc = buildSetupDocument(a, { now: NOW });
    const pay = doc.plans[0]!.income.find((i) => i.owner === "p-partner")!;
    expect(pay.range.end).toMatchObject({ kind: "age", personId: "p-partner", age: 62 });
    const r = simulate(buildSimulationInput(doc, doc.plans[0]!.id));
    expect(r.periods.find((p) => p.year === 2031)!.totals.earnedIncome).toBeGreaterThan(0);
    expect(r.periods.find((p) => p.year === 2033)!.totals.earnedIncome).toBe(0);
  });
});

describe("income promises", () => {
  it.each([
    ["US", "Social Security"],
    ["CA", "CPP"],
  ])("names the omitted benefit for %s", (country, label) => {
    expect(pensionSummary(defaultAnswers(country, NOW))).toContain(label + " is excluded");
  });
  it("reflects the UK pension choice", () => {
    expect(pensionSummary(answers({ includeStatePension: true }))).toContain("include the full");
    expect(pensionSummary(answers())).toContain("excluded");
    expect(pensionSummary(answers({ includeStatePension: false }))).toContain("excluded");
  });
  it("keeps surplus out of a sole locked account", () => {
    const doc = buildSetupDocument(answers({ accounts: answers().accounts.slice(2) }), {
      now: NOW,
    });
    expect(doc.finances.accounts.map((x) => x.type)).toEqual(["uk-workplace-pension", "savings"]);
  });
});

describe("personal inputs", () => {
  it("distinguishes an unknown purchase cost and contributions from a confirmed zero or a loss", () => {
    const a = answers({
      country: "US",
      region: "CO",
      currency: "USD",
      accounts: [
        { key: "a", type: "taxable", name: "Unknown", balance: 6000, owner: "me" },
        { key: "b", type: "taxable", name: "Loss", balance: 6000, owner: "me", basis: 7200 },
        { key: "c", type: "taxable", name: "Zero", balance: 6000, owner: "me", basis: 0 },
        { key: "d", type: "roth-ira", name: "Roth", balance: 10000, owner: "me" },
      ],
    });
    const doc = buildSetupDocument(a, { now: NOW });
    expect(doc.finances.accounts.slice(0, 3).map((x) => x.costBasis)).toEqual([undefined, 7200, 0]);
    expect(doc.finances.accounts[3]!.contributionBasis).toBeUndefined();
    const first = simulate(buildSimulationInput(doc, doc.plans[0]!.id)).periods[0]!;
    expect(
      first.accounts.find((x) => x.accountId === "acc-unknown")?.costBasis,
    ).toBeGreaterThanOrEqual(6000);
  });
  it("applies the investment mix explicitly selected during setup", () => {
    const doc = buildSetupDocument(answers({ bondShare: 0.35 }), { now: NOW });
    expect(doc.plans[0]!.assumptions.bondAllocation).toMatchObject({ kind: "fixed", share: 0.35 });
  });
});

it("uses an explicit US filing status in the plan and dashboard and ignores it after a move", () => {
  const a = answers({
    country: "US",
    region: "CO",
    currency: "USD",
    accounts: [],
    usFilingStatus: "head-of-household",
  });
  const doc = buildSetupDocument(a, { now: NOW });
  const plan = doc.plans[0]!;
  expect(plan.tax.filingStatus).toBe("head-of-household");
  expect(
    reviewItems(doc, plan, { money: String, percent: String }).find((r) => r.id === "tax")?.text,
  ).toContain("Head of household");
  const uk = buildSetupDocument(
    { ...a, country: "GB", region: "ENG", currency: "GBP" },
    { now: NOW },
  );
  expect(uk.plans[0]!.tax.filingStatus).toBe("single");
});

it("never books the full GBP pension as the same number of dollars", () => {
  const a = answers({ includeStatePension: true, currency: "USD" });
  expect(
    buildSetupDocument(a, { now: NOW }).plans[0]!.income.some((i) => i.type === "state-pension"),
  ).toBe(false);
  expect(pensionSummary(a)).toContain("GBP");
});
