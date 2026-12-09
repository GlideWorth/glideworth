/** "Assumptions we made for you": every line is read from the plan, in plain words, with a way to change it. */
import { describe, expect, it } from "vitest";
import { assumptionsMadeForYou } from "../src/features/dashboard/assumptions-made";
import { buildSetupDocument, defaultAnswers } from "../src/features/onboarding/build-document";
import { mergePreferences } from "../src/lib/preferences";

const NOW = new Date(Date.UTC(2026, 10, 15));
const f = {
  money: (v: number) => `£${Math.round(v).toLocaleString("en-GB")}`,
  percent: (v: number, d = 1) => `${(v * 100).toFixed(d)}%`,
};

function setupDoc(country: string, region?: string) {
  return buildSetupDocument(
    {
      ...defaultAnswers(country, NOW),
      ...(region ? { region } : {}),
      you: { name: "Robin", birthMonth: "1985-04" },
      accounts: [],
      salary: { me: 50_000, partner: 0 },
      spending: { essential: 2_000, discretionary: 0, frequency: "monthly" },
      retirementAge: 63,
      lifeExpectancy: 92,
      planName: "Plan",
      assumptions: { inflation: 0.025, stockReturn: 0.06, bondReturn: 0.02 },
    },
    { now: NOW },
  );
}

describe("assumptions we made for you", () => {
  it("UK: plan length, full new State Pension (lower or remove), retirement age, rates and all-shares", () => {
    const doc = setupDoc("GB");
    const plan = doc.plans[0]!;
    const items = assumptionsMadeForYou(doc, plan, f);
    const by = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(items.map((i) => i.id)).toEqual([
      "length",
      "retirement",
      "pension",
      "returns",
      "shares",
    ]);
    expect(by.length!.text).toContain("Until Robin is 92");
    expect(by.retirement!.text).toBe("Robin stops work at 63.");
    const sp = plan.income.find((i) => i.type === "state-pension")!;
    expect(by.pension!.text).toContain(f.money(sp.amount.value));
    expect(by.pension!.text).toContain("full new State Pension");
    expect(by.pension!.action).toEqual({
      label: "Lower or remove it",
      intent: { kind: "open-item", item: "income", id: sp.id },
    });
    expect(by.returns!.text).toMatch(/^Shares grow 6.0% a year.*\(before inflation\)/);
    expect(by.returns!.text).toContain("prices rise 2.5% a year");
    expect(by.shares!.text).toMatch(/All investments are treated as shares/);
  });

  it("reads the values from the plan, not from fixed defaults", () => {
    const doc = setupDoc("GB");
    const plan = doc.plans[0]!;
    const edited = {
      ...plan,
      milestones: plan.milestones.map((m) =>
        m.kind === "life-expectancy"
          ? { ...m, criteria: m.criteria.map((c) => (c.kind === "age" ? { ...c, age: 97 } : c)) }
          : m,
      ),
      assumptions: {
        ...plan.assumptions,
        inflation: { kind: "fixed" as const, rate: 0.04 },
        bondAllocation: { ...plan.assumptions.bondAllocation, kind: "fixed" as const, share: 0.4 },
      },
      income: plan.income.filter((i) => i.type !== "state-pension"),
    };
    const by = Object.fromEntries(assumptionsMadeForYou(doc, edited, f).map((i) => [i.id, i]));
    expect(by.length!.text).toContain("Until Robin is 97");
    expect(by.returns!.text).toContain("prices rise 4.0% a year");
    expect(by.shares!.text).toBe("Investments are treated as 60% shares and 40% bonds.");
    expect(by.pension!.action.intent).toEqual({ kind: "add-income", type: "state-pension" });
  });

  it("US: says no Social Security is included and offers to add it", () => {
    const doc = setupDoc("US", "CA");
    const plan = doc.plans[0]!;
    const pension = assumptionsMadeForYou(doc, plan, f).find((i) => i.id === "pension")!;
    // Either the plan has no Social Security (nothing invented) and the card offers to add it, or it
    // lists the line the plan has. Never a placeholder sold as an assumption without a way to change it.
    if (plan.income.some((i) => i.type === "social-security"))
      expect(pension.action.label).toBe("Change or remove it");
    else {
      expect(pension.text).toContain("includes no Social Security");
      expect(pension.action.intent).toEqual({ kind: "add-income", type: "social-security" });
    }
  });
});

describe("preferences merge", () => {
  it("sets, replaces and removes (null) keys", () => {
    expect(mergePreferences({}, { assumptionsCard: "show" })).toEqual({ assumptionsCard: "show" });
    expect(mergePreferences({ assumptionsCard: "show" }, { assumptionsCard: "dismissed" })).toEqual(
      { assumptionsCard: "dismissed" },
    );
    expect(mergePreferences({ assumptionsCard: "show" }, { assumptionsCard: null })).toEqual({});
  });
});
