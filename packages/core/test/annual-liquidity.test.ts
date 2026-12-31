import { describe, expect, it } from "vitest";
import {
  explainProjection,
  simulate,
  SimulationInput,
  withdrawableAccounts,
  withdrawableCash,
} from "../src/index.js";
import { acct, always, sim } from "./engine-helpers.js";

describe("annual liquidity", () => {
  it("separates debt, a locked pension, cash and taxable investments, even when liquidity is overridden", () => {
    const p = simulate(
      sim({
        accounts: [
          acct("bank", "cash", 1200),
          acct("broker", "taxable", 3600, { behaviour: { liquid: "never" } }),
          acct("pension", "uk-sipp", 12000),
        ],
        finances: {
          debts: [
            {
              id: "loan",
              name: "Loan",
              type: "debt",
              owner: "me",
              balance: 2400,
              interest: { apr: 0 },
              monthlyPayment: { value: 0 },
            },
          ],
        },
        inflation: 0.2,
      }),
    ).periods[0]!;
    expect(p.totals).toMatchObject({ netWorth: 14400, liquidNetWorth: -1200 });
    expect(withdrawableAccounts(p, "nominal")).toBe(4800);
    expect(withdrawableAccounts(p, "real")).toBeCloseTo(4000);
    expect(withdrawableCash(p, "real")).toBeCloseTo(1000);
  });

  it.each([true, false])(
    "applies the property loan exclusion only to liquid net worth (%s)",
    (excludeLoanFromLiquidNetWorth) => {
      const p = simulate(
        sim({
          accounts: [acct("bank", "cash", 1000), acct("overdrawn", "cash", -100)],
          finances: {
            realAssets: [
              {
                id: "house",
                name: "House",
                type: "house",
                owner: "me",
                currentValue: 10000,
                loan: {
                  id: "mortgage",
                  balance: 4000,
                  interest: { apr: 0 },
                  monthlyPayment: { value: 0 },
                },
                behaviour: { appreciation: { kind: "none" }, excludeLoanFromLiquidNetWorth },
              },
            ],
          },
          years: 1,
        }),
      ).periods[0]!;
      expect(p.totals.netWorth).toBe(6900);
      expect(p.totals.liquidNetWorth).toBe(excludeLoanFromLiquidNetWorth ? 900 : -3100);
      expect(withdrawableAccounts(p, "nominal")).toBe(1000);
      expect(withdrawableCash(p, "nominal")).toBe(1000);
    },
  );

  it("keeps the access gates used during settlement when a milestone resolves at close", () => {
    const r = simulate(
      sim({
        start: "2027-12",
        accounts: [
          acct("bank", "cash", 5000, {
            behaviour: {
              withdrawals: { kind: "from", ref: { kind: "milestone", milestoneId: "target" } },
            },
          }),
        ],
        plan: {
          milestones: [
            {
              id: "target",
              name: "Target",
              kind: "custom",
              criteria: [
                {
                  kind: "metric",
                  metric: { kind: "netWorth" },
                  comparator: ">=",
                  threshold: { kind: "amount", amount: { value: 1000 } },
                },
              ],
            },
          ],
          expenses: [
            {
              id: "cost",
              type: "living",
              name: "Costs",
              owner: "me",
              amount: { value: 1200 },
              frequency: "yearly",
              range: always,
            },
          ],
        },
      }),
    );
    const first = r.periods[0]!;
    expect(first.milestonesReached).toContain("target");
    expect(first.totals.shortfall).toBeCloseTo(100);
    expect(first.totals.liquidNetWorth).toBe(0);
    expect(first.accounts[0]).toMatchObject({ closing: 5000, withdrawable: false, liquid: false });
    expect(r.periods[1]!.accounts[0]).toMatchObject({ withdrawable: true, withdrawals: 1200 });
  });

  it("never infers sufficiency or future access from a positive restricted balance", () => {
    const input = SimulationInput.parse(
      sim({
        accounts: [
          acct("reserve", "cash", 100, {
            behaviour: { withdrawals: { kind: "never" }, liquid: "always" },
          }),
        ],
        plan: {
          expenses: [
            {
              id: "cost",
              type: "living",
              name: "Costs",
              owner: "me",
              amount: { value: 1200 },
              frequency: "yearly",
              range: always,
            },
          ],
        },
      }),
    );
    const r = simulate(input);
    const finding = explainProjection(input, r).findings.find((f) => f.code === "FUNDS_LOCKED")!;
    expect(finding.message).not.toMatch(/timing problem|becomes available/);
    expect(finding.message).toMatch(/no later/i);
    expect(r.warnings.find((w) => w.code === "SHORTFALL")!.message).not.toMatch(/used up|yet/);
    expect(r.trace.find((t) => t.code === "SHORTFALL")!.message).not.toMatch(/exhaust/);
  });
});
