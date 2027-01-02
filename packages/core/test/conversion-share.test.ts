import { expect, it } from "vitest";
import { simulate, SimulationInput } from "../src/index.js";
import { netLegacyAtEnd } from "../src/insights/analytics.js";
import { acct, always, sim, flatTax, account } from "./engine-helpers.js";

function fixture() {
  return SimulationInput.parse(
    sim({
      years: 1,
      births: ["1966-01"],
      location: { country: "US", region: "TX" },
      accounts: [acct("cash", "cash", 40000), acct("k", "401k", 100000), acct("r", "roth-ira", 0)],
      plan: {
        tax: {
          ...flatTax(0.1),
          estate: {
            heirTaxDeferredRate: 0.2,
            liquidationCostRate: 0,
            adminCostRate: 0,
            charitableShare: 0,
            heirCapitalGainsRate: 0,
            stepUpBasis: true,
          },
        },
        accountSettings: { k: { taxFreeWithdrawalShare: 0.4 } },
      },
    }),
  );
}
it.each([
  ["auto", 6000],
  ["taxable", 10000],
  ["tax-exempt", 0],
] as const)("applies %s handling to a partially tax-free conversion", (taxHandling, taxable) => {
  const input = fixture();
  const result = simulate({
    ...input,
    plan: {
      ...input.plan,
      flows: [
        {
          kind: "transfer",
          id: "move",
          name: "Move",
          owner: "me",
          range: always,
          fromAccountId: "k",
          to: { kind: "account", accountId: "r" },
          amount: { kind: "amount", amount: { value: 10000 } },
          taxHandling,
        },
      ],
    },
  });
  expect(account(result, 2027, "r").transfersIn).toBe(10000);
  expect(result.periods[0]!.taxes.total).toBeCloseTo(taxable * 0.1);
});
it("uses taxable dollars for strategy conversions under a flat rate", () => {
  const input = fixture();
  const result = simulate({
    ...input,
    plan: {
      ...input.plan,
      taxStrategy: {
        enabled: true,
        target: { kind: "income", amount: { value: 6000 } },
        modules: { withdrawalShielding: false, gainHarvesting: false, rothConversions: true },
      },
    },
  });
  expect(account(result, 2027, "r").transfersIn).toBeCloseTo(10000);
  expect(result.periods[0]!.taxes.total).toBeCloseTo(600);
});
it.each([
  ["tax-deferred", 12000],
  ["tax-free", 0],
] as const)(
  "respects effective %s treatment and the withdrawal share in net legacy",
  (treatment, tax) => {
    const input = fixture();
    input.finances.accounts[1]!.taxTreatment = treatment;
    const legacy = netLegacyAtEnd(input, simulate(input));
    expect(legacy.estate - legacy.netLegacy).toBeCloseTo(tax);
  },
);
it.each([
  ["tax-free", 0],
  ["tax-deferred", 1],
] as const)("skips an explicitly selected %s source with no taxable amount", (treatment, share) => {
  const input = fixture();
  input.finances.accounts[1]!.taxTreatment = treatment;
  input.plan.accountSettings.k = { taxFreeWithdrawalShare: share };
  const result = simulate({
    ...input,
    plan: {
      ...input.plan,
      taxStrategy: {
        enabled: true,
        conversionDestinationAccountId: "r",
        conversionSourceAccountIds: ["k"],
        target: { kind: "income", amount: { value: 6000 } },
        modules: { withdrawalShielding: false, gainHarvesting: false, rothConversions: true },
      },
    },
  });
  expect(account(result, 2027, "r").transfersIn).toBe(0);
});
