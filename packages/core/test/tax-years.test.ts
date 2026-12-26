/**
 * `projectedTaxYears`: the analysis of a projected year must be about the tax the projection charged.
 * The web app used to rebuild the tax input from the result, and was off by more than 3% in most years of
 * four of these five samples.
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../src/engine/simulate.js";
import type { ProjectionResult, SimulationInput } from "../src/engine/types.js";
import { projectedTaxYears } from "../src/insights/tax-years.js";
import {
  createDeSampleDocument,
  createNlSampleDocument,
  createSampleDocument,
  createUaeSampleDocument,
  createUkSampleDocument,
  DE_SAMPLE_PLAN_ID,
  NL_SAMPLE_PLAN_ID,
  SAMPLE_PLAN_ID,
  UAE_SAMPLE_PLAN_ID,
  UK_SAMPLE_PLAN_ID,
} from "../src/samples/index.js";
import { buildSimulationInput } from "../src/scenario.js";
import type { GlideworthDocument } from "../src/schema/index.js";

function estimated(doc: GlideworthDocument, planId: string): SimulationInput {
  const plan = doc.plans.find((p) => p.id === planId)!;
  plan.tax = { ...plan.tax, mode: "estimate" };
  return buildSimulationInput(doc, planId, { trace: "full" });
}

/** Tax the engine charged through the plan's jurisdictions (a first-year bill for the prior year is not). */
const charged = (r: ProjectionResult, i: number) =>
  r.periods[i]!.taxes.lines.filter((l) => l.jurisdictionId !== "engine").reduce(
    (s, l) => s + l.amount,
    0,
  );

const SAMPLES: [string, GlideworthDocument, string][] = [
  ["US", createSampleDocument(), SAMPLE_PLAN_ID],
  ["UK", createUkSampleDocument(), UK_SAMPLE_PLAN_ID],
  ["DE", createDeSampleDocument(), DE_SAMPLE_PLAN_ID],
  ["NL", createNlSampleDocument(), NL_SAMPLE_PLAN_ID],
  ["AE", createUaeSampleDocument(), UAE_SAMPLE_PLAN_ID],
];

describe("projectedTaxYears", () => {
  it.each(SAMPLES)(
    "%s: every year's total and bands are the projection's own",
    (_, doc, planId) => {
      const input = estimated(doc, planId);
      const result = simulate(input);
      const years = projectedTaxYears(input);
      result.periods.forEach((p, i) => {
        const a = years.analyse(i);
        expect(a.year).toBe(p.year);
        expect(a.total).toBeCloseTo(charged(result, i), 4);
        expect(a.brackets).toEqual(p.taxes.brackets);
      });
    },
  );

  it("follows the filing status and people after a death", () => {
    const doc = createSampleDocument();
    const input = estimated(doc, SAMPLE_PLAN_ID);
    const result = simulate(input);
    const i = result.periods.findIndex(
      (p) => Object.values(p.alive).some(Boolean) && !Object.values(p.alive).every(Boolean),
    );
    expect(i).toBeGreaterThan(0);
    expect(projectedTaxYears(input).analyse(i).total).toBeCloseTo(charged(result, i), 4);
  });

  it("gives one marginal rate per year and type, the same in the series and in the year", () => {
    const input = estimated(createUkSampleDocument(), UK_SAMPLE_PLAN_ID);
    const years = projectedTaxYears(input);
    const rates = years.marginalRates("ordinary");
    expect(rates).toHaveLength(simulate(input).periods.length);
    for (const i of [0, 10, 20]) expect(rates[i]).toBe(years.analyse(i).marginalByType.ordinary);
  });

  it("steps the progression up in the year's own money", () => {
    const input = estimated(createUkSampleDocument(), UK_SAMPLE_PLAN_ID);
    const result = simulate(input);
    const years = projectedTaxYears(input);
    const i = 15;
    const prog = years.progression(i, "ordinary");
    expect(prog).toHaveLength(60);
    const reach =
      150_000 * (result.periods[i]!.priceIndex / (1 + result.periods[i]!.market.inflation));
    expect(prog.at(-1)!.extra / reach).toBeCloseTo(1, 1);
    // UK additional rate on that much extra pension or other ordinary income (Income Tax Act 2007 s.6).
    expect(prog.at(-1)!.marginalRate).toBeCloseTo(0.45, 6);
  });

  it("marks years taxed by two countries and analyses them as the home country would", () => {
    const doc = createUkSampleDocument();
    // The same UK household and accounts, living in Ireland: UK pensions and property stay UK-taxed.
    doc.household.location = { country: "IE" };
    const input = estimated(doc, UK_SAMPLE_PLAN_ID);
    const result = simulate({ ...input, options: { ...input.options, strict: false } });
    expect(result.periods[5]!.taxes.byCountry).toBeDefined();
    const a = projectedTaxYears(input).analyse(5);
    expect(a.crossBorder).toBe(true);
    expect(Object.keys(a.byJurisdiction).every((id) => id === "ie" || id.startsWith("ie:"))).toBe(
      true,
    );
    const home = projectedTaxYears(estimated(createUkSampleDocument(), UK_SAMPLE_PLAN_ID));
    expect(home.analyse(5).crossBorder).toBe(false);
  });

  it("names a period that does not exist", () => {
    const years = projectedTaxYears(estimated(createUaeSampleDocument(), UAE_SAMPLE_PLAN_ID));
    expect(() => years.analyse(9_999)).toThrow(/no period 9999/);
  });
});
