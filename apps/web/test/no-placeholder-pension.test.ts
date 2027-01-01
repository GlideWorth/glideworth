/**
 * Plan templates must not invent income. Outside the UK the government pension depends on the person's
 * own record (US Social Security, Canada's CPP, ...), so a template or guided setup adds none; the UK
 * full new State Pension is available by explicit choice.
 */
import { describe, expect, it } from "vitest";
import { buildSetupDocument, defaultAnswers } from "../src/features/onboarding/build-document";
import { newIncome } from "../src/features/plan-editor/state/defaults";
import { buildPlanFromTemplate, PLAN_TEMPLATES } from "../src/features/plans/templates";

const NOW = new Date(Date.UTC(2026, 10, 15));
const GOVERNMENT = new Set(["state-pension", "social-security", "ca-cpp", "ca-oas"]);

function setup(country: string, region?: string, includeStatePension?: boolean) {
  return buildSetupDocument(
    {
      ...defaultAnswers(country, NOW),
      includeStatePension,
      ...(region ? { region } : {}),
      you: { name: "Robin", birthMonth: "1985-04" },
      partner: { name: "Kim", birthMonth: "1987-09" },
      accounts: [],
      salary: { me: 50_000, partner: 40_000 },
      spending: { essential: 2_000, discretionary: 0, frequency: "monthly" },
      retirementAge: 65,
      lifeExpectancy: 92,
      planName: "Plan",
    },
    { now: NOW },
  );
}

describe("no placeholder government pension", () => {
  for (const [country, region] of [["US", "CA"], ["CA", "ON"], ["DE"], ["NL"], ["AU"]] as const) {
    it(`${country}: guided setup and every template start with no pension the user did not enter`, () => {
      const doc = setup(country, region);
      expect(doc.plans[0]!.income.filter((i) => GOVERNMENT.has(i.type))).toEqual([]);
      for (const t of PLAN_TEMPLATES) {
        const plan = buildPlanFromTemplate(t.id, doc, { id: "p", name: t.name });
        expect(
          plan.income.filter((i) => GOVERNMENT.has(i.type)).map((i) => i.amount.value),
          t.id,
        ).toEqual([]);
      }
    });
  }

  it("UK: requires opt-in when a household has not supplied a pension record", () => {
    expect(setup("GB").plans[0]!.income.filter((i) => GOVERNMENT.has(i.type))).toEqual([]);
  });
  it("UK: adds the full new State Pension for each person when selected", () => {
    const doc = setup("GB", undefined, true);
    const sp = doc.plans[0]!.income.filter((i) => i.type === "state-pension");
    expect(sp).toHaveLength(2);
    for (const i of sp) expect(i.amount.value).toBeGreaterThan(10_000);
  });
});

describe("government pension template values", () => {
  it("starts at 0 outside the UK instead of an invented amount", () => {
    const doc = setup("US", "CA");
    const inc = newIncome("social-security", doc, doc.plans[0]);
    expect(inc.amount.value).toBe(0);
    const uk = setup("GB");
    expect(newIncome("state-pension", uk, uk.plans[0]).amount.value).toBeGreaterThan(10_000);
  });
});
