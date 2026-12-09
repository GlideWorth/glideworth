import { describe, expect, it } from "vitest";
import {
  Assumptions,
  auditAssumptions,
  DEFAULT_DIVIDEND_YIELD,
  DEFAULT_REAL_STOCK_RETURN,
  defaultsForCountry,
  defaultStockReturn,
  planDefaultsForHousehold,
  Plan,
  SimulationInput,
} from "../src/index.js";
import { createSampleDocument } from "../src/samples/index.js";

/** Total return on shares above inflation, the way the plan audit measures it. */
function realStockTotal(a: Assumptions): number {
  const rate = (s: Assumptions["inflation"]) => (s.kind === "fixed" ? s.rate : Number.NaN);
  return rate(a.stockReturn) + rate(a.dividendYield) - rate(a.inflation);
}

const COUNTRIES = ["US", "GB", "CA", "AU", "NZ", "IE", "DE", "FR", "NL", "ES", "AE", "XX"];

describe("default share returns for new plans", () => {
  it("are 5% a year above inflation in the schema defaults", () => {
    const a = Assumptions.parse({});
    expect(DEFAULT_REAL_STOCK_RETURN).toBe(0.05);
    expect(realStockTotal(a)).toBeCloseTo(0.05, 10);
    expect(a.dividendYield).toEqual({ kind: "fixed", rate: DEFAULT_DIVIDEND_YIELD });
  });

  it.each(COUNTRIES)("are 5%% above the country's inflation for %s", (country) => {
    const d = defaultsForCountry(country);
    const plan = Plan.parse({
      id: "p",
      householdId: "h",
      name: "New plan",
      ...planDefaultsForHousehold({
        location: { country },
        people: [{ role: "primary", birthMonth: "1980-01" }],
      }),
    });
    expect(plan.assumptions.inflation).toEqual({ kind: "fixed", rate: d.inflation });
    expect(realStockTotal(plan.assumptions)).toBeCloseTo(0.05, 10);
  });

  it("rounds the price growth to a tenth of a percent", () => {
    expect(defaultStockReturn(0.025)).toBe(0.06);
    expect(defaultStockReturn(0.02)).toBe(0.055);
    expect(defaultStockReturn(0.03)).toBe(0.065);
  });

  it("do not trip the audit's optimistic-returns check", () => {
    const doc = createSampleDocument();
    const plan = doc.plans[0]!;
    const fresh = { ...plan, assumptions: Assumptions.parse({}) };
    const findings = auditAssumptions(
      SimulationInput.parse({ household: doc.household, finances: doc.finances, plan: fresh }),
    );
    expect(findings.map((f) => f.code)).not.toContain("RETURNS_HIGH");
  });

  it("leave a plan that already stores its returns as it is", () => {
    const stored = Plan.parse({
      id: "p",
      householdId: "h",
      name: "Existing plan",
      assumptions: {
        inflation: { kind: "fixed", rate: 0.025 },
        stockReturn: { kind: "fixed", rate: 0.07 },
        dividendYield: { kind: "fixed", rate: 0.015 },
      },
    });
    expect(stored.assumptions.stockReturn).toEqual({ kind: "fixed", rate: 0.07 });
  });
});
