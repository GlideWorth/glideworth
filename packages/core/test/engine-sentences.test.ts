/**
 * Numbers in sentences the engine writes (findings, warnings, the partner brief, attribution): ages
 * worked out from dates are whole years, ages set in a plan keep their months in words, counts are
 * grouped, and money uses the household's own currency style ("$", not "US$", for dollars).
 * Synthetic sample households only.
 */
import { describe, expect, it } from "vitest";
import {
  ageAsSet,
  ageInYears,
  buildSimulationInput,
  diffPlans,
  explainDifference,
  simulate,
} from "../src/index.js";
import { defaultLocale, fmtAge, fmtMoney, fmtNumber } from "../src/insights/format.js";
import { createSampleDocument, SAMPLE_PLAN_ID } from "../src/samples/index.js";
import { singleCountryCorpus } from "./fixtures/single-country-corpus.js";

/** A decimal age in a sentence, like "at age 54.3" or "lives to 90.16666666666667". */
const DECIMAL_AGE = /\bage(?:d| of)? \d+\.\d|lives to \d+\.\d/;

describe("ages in sentences", () => {
  it("rounds ages down to whole years", () => {
    expect(ageInYears(90.16666666666667)).toBe("90");
    expect(ageInYears(57.99)).toBe("57");
    expect(ageInYears(65)).toBe("65");
  });

  it("keeps the months of an age set in a plan, in words", () => {
    expect(ageAsSet(59.5)).toBe("59 and 6 months");
    expect(ageAsSet(55 + 1 / 12)).toBe("55 and 1 month");
    expect(ageAsSet(55)).toBe("55");
    expect(ageAsSet(66.99999)).toBe("67");
    expect(fmtAge(57.5)).toBe("57 and 6 months");
  });

  it("writes no decimal ages in the early-withdrawal warnings", () => {
    const early = singleCountryCorpus().find((c) => c.name === "sample-us:plan-early");
    expect(early).toBeDefined();
    const r = simulate(structuredClone(early!.input));
    const penalty = r.warnings.filter((w) => /early-withdrawal penalty/.test(w.message));
    expect(penalty.length).toBeGreaterThan(0);
    for (const w of r.warnings) expect(w.message).not.toMatch(DECIMAL_AGE);
    expect(penalty[0]!.message).toMatch(
      /at age \d+, before its penalty-free age of 59 and 6 months/,
    );
  });
});

describe("money and counts in sentences", () => {
  it("writes dollars as $ when no locale is given", () => {
    expect(defaultLocale("USD")).toBe("en-US");
    expect(fmtMoney(645_897, { currency: "USD" })).toBe("$645,897");
    expect(fmtMoney(1_200, { currency: "GBP" })).toBe("£1,200");
    expect(fmtMoney(1_200, { currency: "USD", locale: "en-GB" })).toBe("US$1,200");
  });

  it("groups whole counts", () => {
    expect(fmtNumber(1000, { currency: "USD" }, 0)).toBe("1,000");
  });

  it("Compare's attribution writes $ for a US household", () => {
    const doc = createSampleDocument();
    const base = buildSimulationInput(doc, SAMPLE_PLAN_ID, { trace: "off" });
    const other = structuredClone(base);
    const spend = other.plan.expenses[0]!;
    spend.amount = { ...spend.amount, value: spend.amount.value * 1.5 };
    const a = simulate(base);
    const b = simulate(other);
    const text = explainDifference(a, b, diffPlans(base.plan, other.plan))
      .findings.map((f) => f.message)
      .join(" ");
    expect(a.meta.currency).toBe("USD");
    expect(text).toMatch(/\$\d/);
    expect(text).not.toMatch(/US\$/);
  });
});
