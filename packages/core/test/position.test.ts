/** `financesPosition`: one set of rules for what a household has and owes today. */
import { describe, expect, it } from "vitest";
import { simulate } from "../src/engine/simulate.js";
import { financesPosition, snapshotOfFinances } from "../src/insights/position.js";
import {
  createDeSampleDocument,
  createNlSampleDocument,
  createSampleDocument,
  createUaeSampleDocument,
  createUkSampleDocument,
} from "../src/samples/index.js";
import { buildSimulationInput } from "../src/scenario.js";
import { Account, Debt, type GlideworthDocument, RealAsset } from "../src/schema/index.js";

const OWNER = "p1";

/** A synthetic UK household; amounts are round so every expected total can be checked by hand. */
function household(birthMonth = "1980-01"): GlideworthDocument["household"] {
  const h = structuredClone(createUkSampleDocument().household);
  h.people = [{ ...h.people[0]!, id: OWNER, role: "primary", birthMonth }];
  h.planningMode = "individual";
  return h;
}
type Finances = GlideworthDocument["finances"];
function finances(over: Partial<Finances>): Finances {
  return { asOf: "2026-04", accounts: [], realAssets: [], debts: [], fxRates: [], ...over };
}
const account = (id: string, balance: number, over: object = {}) =>
  Account.parse({ id, name: id, type: "savings", owner: OWNER, balance, ...over });
const house = (id: string, currentValue: number, loan: number, over: object = {}) =>
  RealAsset.parse({
    id,
    name: id,
    type: "house",
    owner: OWNER,
    currentValue,
    ...(loan
      ? {
          loan: {
            id: `${id}-loan`,
            name: "Mortgage",
            type: "mortgage",
            owner: OWNER,
            balance: loan,
            interest: { apr: 0.04 },
            monthlyPayment: { value: 1_000, basis: "nominal" },
          },
        }
      : {}),
    ...over,
  });
const debt = (id: string, balance: number, over: object = {}) =>
  Debt.parse({
    id,
    name: id,
    type: "personal-loan",
    owner: OWNER,
    balance,
    interest: { apr: 0.07 },
    monthlyPayment: { value: 100, basis: "nominal" },
    ...over,
  });

const USD = [{ from: "USD", to: "GBP", rate: 0.8, annualDrift: 0 }];

describe("financesPosition", () => {
  it("adds accounts and property, less loans and debts", () => {
    const p = financesPosition(
      finances({
        accounts: [account("cash", 10_000)],
        realAssets: [house("home", 300_000, 200_000)],
        debts: [debt("car", 5_000)],
      }),
      household(),
    );
    expect(p).toMatchObject({
      accounts: 10_000,
      realAssets: 300_000,
      loans: 200_000,
      debts: 5_000,
      assets: 310_000,
      liabilities: 205_000,
      netWorth: 105_000,
      byCategory: { cash: 10_000, "real-assets": 300_000, loans: 200_000, debt: 5_000 },
      byOwner: { [OWNER]: 105_000 },
      unpriced: [],
    });
  });

  it("leaves archived items out", () => {
    const p = financesPosition(
      finances({
        accounts: [account("cash", 10_000), account("old", 99_999, { archived: true })],
        realAssets: [house("sold", 300_000, 200_000, { archived: true })],
        debts: [debt("repaid", 5_000, { archived: true })],
      }),
      household(),
    );
    expect(p.netWorth).toBe(10_000);
    expect(p.liabilities).toBe(0);
    expect(p.byCategory).toEqual({ cash: 10_000 });
  });

  it.each([
    ["a direct pair", USD],
    ["an inverse pair", [{ from: "GBP", to: "USD", rate: 1.25, annualDrift: 0 }]],
  ])("converts foreign amounts through %s", (_, fxRates) => {
    const p = financesPosition(
      finances({
        accounts: [account("cash", 1_000), account("usd", 1_000, { currency: "USD" })],
        realAssets: [house("flat", 100_000, 50_000, { currency: "USD" })],
        debts: [debt("card", 500, { currency: "USD" })],
        fxRates,
      }),
      household(),
    );
    // 1,000 + 800 + 80,000 - 40,000 - 400
    expect(p.netWorth).toBeCloseTo(41_400, 6);
    expect(p.unpriced).toEqual([]);
  });

  it("uses a plan's own rate in place of the household's", () => {
    const f = finances({ accounts: [account("usd", 1_000, { currency: "USD" })], fxRates: USD });
    const plan = [{ from: "GBP", to: "USD", rate: 2, annualDrift: 0 }];
    expect(financesPosition(f, household()).netWorth).toBeCloseTo(800, 6);
    expect(financesPosition(f, household(), plan).netWorth).toBeCloseTo(500, 6);
  });

  it("leaves a currency with no rate out of every total and says how much", () => {
    const p = financesPosition(
      finances({
        accounts: [account("cash", 1_000), account("usd", 12_000, { currency: "USD" })],
        realAssets: [house("flat", 90_000, 40_000, { currency: "EUR" })],
        debts: [debt("card", 3_000, { currency: "USD" })],
      }),
      household(),
    );
    expect(p.netWorth).toBe(1_000);
    expect(p.liabilities).toBe(0);
    expect(p.liquid).toBe(1_000);
    expect(p.unpriced).toEqual([
      { currency: "EUR", amount: 50_000 },
      { currency: "USD", amount: 9_000 },
    ]);
  });

  describe("liquid", () => {
    const sipp = (over: object = {}) => [
      account("sipp", 50_000, {
        type: "uk-sipp",
        behaviour: { liquid: "whenWithdrawable", ...over },
      }),
    ];
    // Normal minimum pension age: 55, and 57 from 6 April 2028 (source: UK_PENSION_ACCESS, tax/data/uk.ts).
    it.each([
      ["1971-05", "2026-04", 0], // 54
      ["1971-04", "2026-04", 50_000], // 55
      ["1972-05", "2028-04", 0], // 55, but 57 is needed by then
      ["1971-04", "2028-04", 50_000], // 57
    ])("a UK pension of someone born %s, in %s", (birth, asOf, liquid) => {
      for (const kind of ["always", "afterQualifiedAge"])
        expect(
          financesPosition(
            finances({ asOf, accounts: sipp({ withdrawals: { kind } }) }),
            household(birth),
          ).liquid,
          kind,
        ).toBe(liquid);
    });

    it("an account closed until a milestone is not liquid; one open until a milestone is", () => {
      const ref = { kind: "milestone", milestoneId: "retire", offsetMonths: 0 };
      const at = (kind: string) =>
        financesPosition(
          finances({
            accounts: [account("a", 1_000, { behaviour: { withdrawals: { kind, ref } } })],
          }),
          household(),
        ).liquid;
      expect(at("from")).toBe(0);
      expect(at("until")).toBe(1_000);
    });
  });

  it.each([
    ["US", createSampleDocument()],
    ["UK", createUkSampleDocument()],
    ["DE", createDeSampleDocument()],
    ["NL", createNlSampleDocument()],
    ["AE", createUaeSampleDocument()],
  ])("%s sample: agrees with the position the projection starts from", (_, doc) => {
    const plan = doc.plans[0]!;
    const first = simulate(buildSimulationInput(doc, plan.id)).periods[0]!;
    const p = financesPosition(doc.finances, doc.household, plan.assumptions.fxRates);
    const today = new Set(doc.finances.accounts.map((a) => a.id));
    const opening = first.accounts.filter((a) => today.has(a.accountId));
    expect(p.accounts).toBeCloseTo(
      opening.reduce((s, a) => s + a.opening, 0),
      6,
    );
    const drawable = opening.filter((a) => a.liquid).reduce((s, a) => s + a.opening, 0);
    const counted = doc.finances.realAssets
      .filter((r) => !r.behaviour.excludeLoanFromLiquidNetWorth)
      .reduce((s, r) => s + (r.loan?.balance ?? 0), 0);
    expect(p.liquid).toBeCloseTo(drawable - counted - p.debts, 6);
  });
});

describe("snapshotOfFinances", () => {
  it("records converted totals and each balance in its own currency, archived items left out", () => {
    const f = finances({
      accounts: [
        account("cash", 1_000),
        account("usd", 1_000, { currency: "USD" }),
        account("old", 7, { archived: true }),
      ],
      debts: [debt("card", 300)],
      fxRates: USD,
    });
    expect(snapshotOfFinances(f, household())).toEqual({
      netWorth: 1_500,
      assets: 1_800,
      liabilities: 300,
      byCategory: { cash: 1_800, debt: 300 },
      accounts: [
        { accountId: "cash", balance: 1_000, currency: "GBP", rateToBase: 1 },
        { accountId: "usd", balance: 1_000, currency: "USD", rateToBase: 0.8 },
      ],
      realAssets: [],
      debts: [{ debtId: "card", balance: 300 }],
    });
  });
});
