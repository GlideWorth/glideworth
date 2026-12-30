import { describe, expect, it } from "vitest";
import { type IncomeEventInput, simulate } from "../src/index.js";
import { acct, always, between, expectInvariants, from, sim } from "./engine-helpers.js";

const cash = acct("c", "cash", 0);
const payment = {
  id: "receipt",
  name: "Receipt",
  owner: "me",
  type: "other" as const,
  amount: { value: 1200, basis: "nominal" as const },
  frequency: "once" as const,
  change: { kind: "none" as const },
  growFromToday: false,
  range: between("2027-01", "2027-02"),
  recurrence: { yearsBetween: 1, until: { kind: "date" as const, date: "2037-01" } },
};

describe("annual funding and scheduled receipts", () => {
  it("flags an empty rate window without suppressing once or same-month inclusive entries", () => {
    const range = between("2027-05", "2027-05");
    const base = { ...payment, recurrence: undefined, range };
    const rate = { ...base, frequency: "monthly" as const };
    const r = simulate(
      sim({
        accounts: [cash],
        plan: {
          income: [
            { ...base, id: "once" },
            { ...rate, id: "empty" },
            { ...rate, id: "inclusive", range: { ...range, endInclusive: true } },
            { ...rate, id: "off", enabled: false },
          ],
        },
      }),
    );
    expect(r.periods[0]!.totals.income).toBe(2400);
    expect(
      r.warnings.filter((w) => w.message.includes("no active months")).map((w) => w.refs),
    ).toEqual([["empty"]]);
  });

  it("distinguishes fixed January receipts, a one-month rate, yearly proration and re-anchored purchasing power", () => {
    const receipts = (event: IncomeEventInput[]) =>
      simulate(
        sim({
          accounts: [cash],
          start: "2026-12",
          years: 12,
          inflation: 0.025,
          plan: { income: event },
        }),
      ).periods.map((p) => p.totals.income);
    const fixed = receipts([payment]);
    expect(fixed).toEqual([0, ...Array(10).fill(1200), 0, 0]);
    expect(fixed.reduce((s, n) => s + n, 0)).toBe(12000);
    const monthly = {
      ...payment,
      frequency: "monthly" as const,
      recurrence: { ...payment.recurrence, yearsBetween: 11 / 12 },
    };
    expect(receipts([monthly])).toEqual(fixed);
    expect(receipts([{ ...monthly, frequency: "yearly" }])[2]).toBe(100);
    const real = receipts([{ ...payment, amount: { value: 1200, basis: "real" } }]);
    expect(real[2]).toBeCloseTo(1200 * 1.025 ** (13 / 12), 6);
  });

  it("pools December sale proceeds with January bills and preserves wealth across the sale", () => {
    const r = simulate(
      sim({
        accounts: [cash],
        finances: {
          realAssets: [
            {
              id: "land",
              type: "land",
              owner: "me",
              name: "Plot",
              currentValue: 60000,
              purchasePrice: 60000,
              behaviour: {
                appreciation: { kind: "none" },
                sale: { at: { kind: "date", date: "2028-12" }, brokerFeeRate: 0 },
              },
            },
          ],
        },
        plan: {
          expenses: [
            {
              id: "bill",
              type: "living",
              name: "Bill",
              owner: "me",
              amount: { value: 300 },
              frequency: "once",
              range: from("2028-01"),
            },
          ],
        },
      }),
    );
    expect(r.meta.resolution).toBe("annual");
    expect(r.summary.success).toBe(true);
    expect(r.periods.flatMap((p) => p.ledger).filter((l) => l.kind === "sale")).toMatchObject([
      { amount: 60000, to: "pool" },
    ]);
    expect(r.periods.map((p) => p.totals.cash)).toEqual([0, 59700, 59700]);
    expect(r.periods.map((p) => p.totals.netWorth)).toEqual([60000, 59700, 59700]);
    expect(r.periods[1]!.totals.income).toBe(0);
    expectInvariants(r);
  });

  it("includes a protected reserve in wealth while leaving a bill unfunded", () => {
    const r = simulate(
      sim({
        years: 1,
        accounts: [
          cash,
          acct("reserve", "cash", 3000, {
            behaviour: { withdrawals: { kind: "never" }, liquid: "never" },
          }),
        ],
        plan: {
          expenses: [
            {
              id: "bill",
              type: "living",
              name: "Bill",
              owner: "me",
              amount: { value: 300 },
              frequency: "yearly",
              range: always,
            },
          ],
        },
      }),
    );
    expect(r.periods[0]!.totals).toMatchObject({
      netWorth: 3000,
      liquidNetWorth: 0,
      shortfall: 300,
      spending: 0,
    });
  });
});
