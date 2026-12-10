/**
 * One definition per headline metric (engine/metrics.ts): spending, withdrawal rate and savings
 * rate. Hand-checkable numbers first, then the engine and the sample household against them.
 */
import { describe, expect, it } from "vitest";
import {
  buildSimulationInput,
  explainYear,
  firstFullRetirementIndex,
  loanPaymentSpendingShare,
  loanPaymentsIn,
  type PeriodResult,
  type ProjectionResult,
  retirementWithdrawalRate,
  savingsRateOver,
  savingsRateWhileWorking,
  simulate,
  spendingIn,
  withdrawalRateOf,
} from "../src/index.js";
import { createSampleDocument } from "../src/samples/index.js";
import { acct, always, flatTax, period, sim } from "./engine-helpers.js";

const FULL = {
  includeMortgage: true,
  includeMortgagePrincipal: true,
  includeConsumerDebtPrincipal: true,
};

describe("spending", () => {
  it("counts a loan payment in full by default, the interest share only when principal is left out", () => {
    // 1,000 paid, 400 of it interest.
    expect(loanPaymentSpendingShare("loan-payment", FULL, 400, 1_000)).toBe(1);
    expect(loanPaymentSpendingShare("debt-payment", FULL, 400, 1_000)).toBe(1);
    const interestOnly = {
      ...FULL,
      includeMortgagePrincipal: false,
      includeConsumerDebtPrincipal: false,
    };
    expect(loanPaymentSpendingShare("loan-payment", interestOnly, 400, 1_000)).toBe(0.4);
    expect(loanPaymentSpendingShare("debt-payment", interestOnly, 400, 1_000)).toBe(0.4);
    expect(
      loanPaymentSpendingShare("loan-payment", { ...FULL, includeMortgage: false }, 400, 1_000),
    ).toBe(0);
  });

  it("is living costs plus mortgage payments in full: 20,000 + 12 x 1,000 = 32,000, taxes left out", () => {
    const input = sim({
      accounts: [acct("c", "cash", 100_000)],
      finances: {
        realAssets: [
          {
            id: "h",
            name: "Home",
            type: "house",
            owner: "me",
            currentValue: 300_000,
            loan: {
              id: "l",
              balance: 120_000,
              interest: { apr: 0.06, method: "simple" },
              monthlyPayment: { value: 1_000, basis: "nominal" },
            },
            behaviour: { appreciation: { kind: "none" } },
          },
        ],
      },
      plan: {
        tax: flatTax(0.1),
        income: [
          {
            id: "sal",
            name: "Salary",
            type: "salary" as const,
            owner: "me",
            amount: { value: 60_000 },
            frequency: "yearly" as const,
            range: always,
          },
        ],
        expenses: [
          {
            id: "living",
            type: "living" as const,
            name: "Living",
            owner: "me",
            amount: { value: 20_000 },
            frequency: "yearly" as const,
            range: always,
          },
        ],
      },
      years: 1,
    });
    const p = period(simulate(input), 2027);
    expect(p.totals.taxes).toBeGreaterThan(0);
    expect(spendingIn(p, "nominal")).toBeCloseTo(32_000, 6);
    expect(loanPaymentsIn(p, "nominal")).toBeCloseTo(12_000, 6);
  });
});

describe("withdrawal rate", () => {
  it("is withdrawals from invested savings over their opening balance; cash is left out of both", () => {
    // 4,000 out of 200,000 invested = 2%. The 5,000 taken from cash does not count.
    expect(
      withdrawalRateOf([
        { category: "cash", opening: 10_000, withdrawals: 5_000 },
        { category: "taxable", opening: 100_000, withdrawals: 4_000 },
        { category: "tax-deferred", opening: 100_000, withdrawals: 0 },
      ]),
    ).toBe(0.02);
    expect(
      withdrawalRateOf([{ category: "cash", opening: 10_000, withdrawals: 5_000 }]),
    ).toBeNull();
  });
});

/** A projection reduced to what the year-selection helpers read. */
function fakeResult(
  rows: {
    year: number;
    months?: number;
    wr?: number | null;
    saved?: number;
    income?: number;
    pi?: number;
  }[],
  retirementYear: number | null,
  retirementMonth: string | null,
): ProjectionResult {
  const periods = rows.map(
    (r, i) =>
      ({
        index: i,
        year: r.year,
        startMonth: `${r.year}-${r.months && r.months < 12 ? String(13 - r.months).padStart(2, "0") : "01"}`,
        months: r.months ?? 12,
        priceIndex: r.pi ?? 1,
        priceIndexStart: r.pi ?? 1,
        totals: {
          withdrawalRate: r.wr ?? null,
          savedFromIncome: r.saved ?? 0,
          afterTaxIncome: r.income ?? 0,
        },
      }) as unknown as PeriodResult,
  );
  return { periods, summary: { retirementYear, retirementMonth } } as unknown as ProjectionResult;
}

describe("first full year of retirement", () => {
  const rows = [
    { year: 2040 },
    { year: 2041, wr: 0.02 },
    { year: 2042, wr: 0 },
    { year: 2043, wr: 0.05 },
  ];

  it("skips a retirement year that is only partly retired, and a year with no withdrawal", () => {
    const r = fakeResult(rows, 2041, "2041-06");
    expect(firstFullRetirementIndex(r)).toBe(2);
    expect(retirementWithdrawalRate(r)).toEqual({ rate: 0.05, year: 2043, periodIndex: 3 });
  });

  it("uses the retirement year itself when retirement starts with it", () => {
    const r = fakeResult(rows, 2041, "2041-01");
    expect(firstFullRetirementIndex(r)).toBe(1);
    expect(retirementWithdrawalRate(r)?.rate).toBe(0.02);
  });

  it("is null when the plan never retires", () => {
    expect(retirementWithdrawalRate(fakeResult(rows, null, null))).toBeNull();
  });
});

describe("savings rate", () => {
  it("sums saved and take-home pay in today's money before dividing", () => {
    // Year 1: 10,000 of 50,000. Year 2, prices doubled: 20,000 of 100,000 nominal = 10,000 of
    // 50,000 in today's money. (10,000 + 10,000) / (50,000 + 50,000) = 20%.
    const r = fakeResult(
      [
        { year: 2030, saved: 10_000, income: 50_000 },
        { year: 2031, saved: 20_000, income: 100_000, pi: 2 },
      ],
      null,
      null,
    );
    expect(savingsRateOver(r.periods)).toBeCloseTo(0.2, 12);
    expect(savingsRateOver([])).toBeNull();
  });

  it("while working leaves the retirement years out instead of counting them as 0%", () => {
    // Working: 15,000 of 60,000 = 25%. Retired from 2032: nothing saved of 30,000.
    const r = fakeResult(
      [
        { year: 2030, saved: 15_000, income: 60_000 },
        { year: 2031, saved: 15_000, income: 60_000 },
        { year: 2032, saved: 0, income: 30_000 },
        { year: 2033, saved: 0, income: 30_000 },
      ],
      2032,
      "2032-01",
    );
    expect(savingsRateWhileWorking(r)).toBeCloseTo(0.25, 12);
    expect(savingsRateOver(r.periods)).toBeCloseTo(30_000 / 180_000, 12);
  });
});

describe("the sample household", () => {
  const doc = createSampleDocument();
  const input = buildSimulationInput(doc, "plan-main");
  const result = simulate(input);

  it("spending is every line paid that is not marked 'not spending', loan payments in full", () => {
    for (const p of result.periods) {
      const lines = p.expenses
        .filter((e) => e.spendingType !== "not-spending")
        .reduce((s, e) => s + Math.max(0, e.funded), 0);
      expect(p.totals.spending).toBeCloseTo(lines, 6);
    }
    expect(result.periods.some((p) => loanPaymentsIn(p) > 0)).toBe(true);
  });

  it("every period's withdrawal rate follows withdrawalRateOf over its accounts", () => {
    for (const p of result.periods)
      expect(p.totals.withdrawalRate).toBe(withdrawalRateOf(p.accounts));
  });

  it("explain_year reports the same three figures", () => {
    const i = firstFullRetirementIndex(result)!;
    for (const idx of [0, i]) {
      const p = result.periods[idx]!;
      const y = explainYear(input, result, idx);
      expect(y.spending).toBe(spendingIn(p, "real"));
      expect(y.loanPayments).toBe(loanPaymentsIn(p, "real"));
      expect(y.savingsRate).toBe(p.totals.savingsRate);
      expect(y.withdrawalRate).toBe(p.totals.withdrawalRate);
    }
  });
});
