import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN_DEFAULTS, migratePrefs } from "../src/stores/prefs";

describe("plan defaults for new plans", () => {
  it("assume shares return about 5% a year above inflation (with the plan's 1.5% dividends)", () => {
    const { inflation, stockReturn } = DEFAULT_PLAN_DEFAULTS;
    expect(stockReturn + 0.015 - inflation).toBeCloseTo(0.05, 10);
  });

  it("assume bonds return about 2% a year above inflation (with the plan's 3% bond yield)", () => {
    const { inflation, bondReturn } = DEFAULT_PLAN_DEFAULTS;
    expect(bondReturn + 0.03 - inflation).toBeCloseTo(0.02, 10);
  });
});

describe("migratePrefs (stored preferences version 1 -> 2)", () => {
  const v1 = (stockReturn: number, bondReturn: number) => ({
    dateStyle: "medium",
    planDefaults: {
      retirementAge: 0,
      lifeExpectancy: 92,
      inflation: 0.025,
      stockReturn,
      bondReturn,
    },
  });

  it("moves the old untouched defaults to the new ones", () => {
    const out = migratePrefs(v1(0.07, 0.035), 1) as ReturnType<typeof v1>;
    expect(out.planDefaults.stockReturn).toBe(DEFAULT_PLAN_DEFAULTS.stockReturn);
    expect(out.planDefaults.bondReturn).toBe(DEFAULT_PLAN_DEFAULTS.bondReturn);
    expect(out.dateStyle).toBe("medium");
  });

  it("keeps values someone typed in", () => {
    const out = migratePrefs(v1(0.08, 0.02), 1) as ReturnType<typeof v1>;
    expect(out.planDefaults.stockReturn).toBe(0.08);
    expect(out.planDefaults.bondReturn).toBe(0.02);
  });

  it("leaves current-version state alone", () => {
    const state = v1(0.07, 0.035);
    expect(migratePrefs(state, 2)).toBe(state);
  });
});
