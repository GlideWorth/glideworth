/**
 * Loans whose payment does not cover their interest: the projection's balance grows for the whole
 * plan, and the audit says so. Synthetic round numbers; zero returns, zero inflation and 0% tax
 * unless stated (see engine-helpers).
 */
import { describe, expect, it } from "vitest";
import { auditAssumptions, SimulationInput, simulate, unpaidLoans } from "../src/index.js";
import type { DebtInput, RealAssetInput } from "../src/schema/assets-debts.js";
import { acct, type Over, sim } from "./engine-helpers.js";

const debt = (over: Partial<DebtInput> = {}): DebtInput => ({
  id: "car",
  name: "Car loan",
  type: "auto-loan",
  owner: "me",
  balance: 10_000,
  // 24% a year, charged monthly: 2% of 10,000 = 200 a month of interest.
  interest: { apr: 0.24 },
  monthlyPayment: { value: 100, basis: "nominal" },
  ...over,
});

const house = (loan: Partial<NonNullable<RealAssetInput["loan"]>> = {}): RealAssetInput => ({
  id: "home",
  name: "Home",
  type: "house",
  owner: "me",
  currentValue: 300_000,
  purchasePrice: 300_000,
  behaviour: { appreciation: { kind: "none" } },
  loan: {
    id: "mortgage",
    balance: 200_000,
    // 6% a year: 1,000 a month of interest.
    interest: { apr: 0.06 },
    monthlyPayment: { value: 500, basis: "nominal" },
    ...loan,
  },
});

function run(over: Over) {
  const input = SimulationInput.parse(
    sim({ accounts: [acct("c", "cash", 1_000_000)], years: 10, ...over }),
  );
  const result = simulate(input);
  return { input, result, findings: auditAssumptions(input, { result }) };
}

const neverPaid = (findings: ReturnType<typeof auditAssumptions>) =>
  findings.filter((f) => f.code === "LOAN_NEVER_PAID_OFF");

describe("loans that are never paid off", () => {
  it("flags a debt whose payment is below its interest, with the amount owed at the end", () => {
    const { input, result, findings } = run({ finances: { debts: [debt()] } });
    const [loan] = unpaidLoans(input, result);
    expect(loan).toMatchObject({ id: "car", kind: "debt", name: "Car loan", currency: "GBP" });
    expect(loan!.startBalance).toBe(10_000);
    // The balance compounds at 2% a month while 100 is paid: well over double after ten years.
    expect(loan!.endBalance).toBeGreaterThan(50_000);
    expect(loan!.endBalance).toBeCloseTo(result.periods.at(-1)!.debts[0]!.closing, 6);

    const [f] = neverPaid(findings);
    expect(f).toMatchObject({
      severity: "warning",
      refs: ["car"],
      title: "Car loan is never paid off",
    });
    expect(f!.message).toContain("£10,000 today");
    expect(f!.message).toContain(`at the end of ${loan!.endYear}`);
    expect(f!.periodIndex).toBe(result.periods.length - 1);
  });

  it("states the end balance in today's money", () => {
    const { input, result } = run({ finances: { debts: [debt()] }, inflation: 0.03 });
    const [loan] = unpaidLoans(input, result);
    const last = result.periods.at(-1)!;
    expect(loan!.endBalanceReal).toBeCloseTo(loan!.endBalance / last.priceIndex, 6);
  });

  it("does not flag a debt that is being paid off", () => {
    const { input, result, findings } = run({
      finances: { debts: [debt({ monthlyPayment: { value: 500, basis: "nominal" } })] },
    });
    expect(unpaidLoans(input, result)).toEqual([]);
    expect(neverPaid(findings)).toEqual([]);
  });

  it("does not flag an interest-only debt, whose balance holds steady", () => {
    const { findings } = run({
      finances: { debts: [debt({ monthlyPayment: { value: 200, basis: "nominal" } })] },
    });
    expect(neverPaid(findings)).toEqual([]);
  });

  it("does not flag a debt that is forgiven before the plan ends", () => {
    const { findings } = run({
      finances: {
        debts: [
          debt({
            behaviour: { forgiveness: { at: { kind: "date", date: "2030-01" }, taxable: false } },
          } as Partial<DebtInput>),
        ],
      },
    });
    expect(neverPaid(findings)).toEqual([]);
  });

  it("flags a loan on a property whose payment is below its interest", () => {
    const { input, result, findings } = run({ finances: { realAssets: [house()] } });
    const [loan] = unpaidLoans(input, result);
    expect(loan).toMatchObject({ id: "home", kind: "asset-loan", name: "Home" });
    expect(loan!.endBalance).toBeGreaterThan(200_000);
    expect(neverPaid(findings).map((f) => f.title)).toEqual(["Home is never paid off"]);
  });

  it("does not flag a property loan whose term ends inside the plan (the balance is paid then)", () => {
    const { findings } = run({
      finances: {
        realAssets: [house({ termEnd: { kind: "date", date: "2032-01", offsetMonths: 0 } })],
      },
    });
    expect(neverPaid(findings)).toEqual([]);
  });
});
