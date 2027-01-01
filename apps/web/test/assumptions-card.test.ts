import {
  reviewItems,
  setupReviews,
  updateReviews,
  newFinanceReviews,
} from "../src/features/dashboard/assumption-review";
import { newAccount, newDebt, newRealAsset } from "../src/features/plan-editor/state/defaults";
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
      includeStatePension: country === "GB",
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

describe("assumptions after editing", () => {
  it("does not call a reduced, nominal pension the full UK estimate in today's money", () => {
    const doc = setupDoc("GB");
    const plan = doc.plans[0]!;
    const pension = plan.income.find((i) => i.type === "state-pension")!;
    pension.amount = { value: 5000, basis: "nominal" };
    const line = assumptionsMadeForYou(doc, plan, f).find((x) => x.id === "pension")!;
    expect(line.text).toContain("future money");
    expect(line.text).not.toContain("full new State Pension");
    expect(line.action.label).toBe("Change or remove it");
  });
  it("keeps foreign benefits in their original units and distinguishes a one-off from a yearly amount", () => {
    const doc = setupDoc("GB");
    const plan = doc.plans[0]!;
    const pension = plan.income.find((i) => i.type === "state-pension")!;
    pension.currency = "USD";
    pension.frequency = "once";
    const line = assumptionsMadeForYou(doc, plan, f).find((x) => x.id === "pension")!;
    expect(line.text).toContain("USD");
    expect(line.text).not.toContain("a year");
    expect(line.text).not.toContain("£");
  });
  it("does not invent a work stop from an unlinked retirement milestone", () => {
    const doc = setupDoc("GB");
    const plan = doc.plans[0]!;
    plan.income = [];
    expect(
      assumptionsMadeForYou(doc, plan, f).find((x) => x.id === "retirement")!.text,
    ).not.toContain("stops work");
  });
});

describe("review history", () => {
  const entered = { retirement: true, length: false, partner: false };
  it("remembers the origin, never derives it from a matching number and reopens only changed inputs", () => {
    const doc = setupDoc("GB");
    const plan = doc.plans[0]!;
    const receipts = setupReviews(doc, entered).map((r) => ({ ...r, reviewed: true }));
    expect(receipts.map((r) => r.source)).toContain("estimate");
    const rows = reviewItems(doc, plan, f, receipts);
    expect(rows.find((x) => x.id === "retirement")!.receipt.source).toBe("entered");
    expect(rows.find((x) => x.id === "length")!.receipt.source).toBe("default");
    expect(reviewItems(doc, plan, f).every((x) => x.receipt.source === "unknown")).toBe(true);
    const mask = { money: () => "hidden", percent: () => "hidden", hidden: true };
    expect(reviewItems(doc, plan, mask, receipts).every((x) => x.receipt.reviewed)).toBe(true);
    expect(JSON.stringify(receipts)).not.toContain("Robin");
    plan.assumptions.inflation = { kind: "fixed", rate: 0.025001 };
    const reopened = reviewItems(doc, plan, f, receipts).filter((x) => !x.receipt.reviewed);
    expect(reopened.map((x) => x.id)).toEqual(["returns"]);
    expect(reopened[0]!.receipt.source).toBe("changed");
    expect(
      reviewItems(doc, { ...plan, id: "copy" }, f, receipts).every((x) => !x.receipt.reviewed),
    ).toBe(true);
    expect(
      reviewItems(
        { ...doc, household: { ...doc.household, id: "other" } },
        plan,
        f,
        receipts,
      ).every((x) => !x.receipt.reviewed),
    ).toBe(true);
  });
  it("links an account, a financed home and a loan to live records only", () => {
    const doc = setupDoc("US", "CO");
    const plan = doc.plans[0]!;
    const ctx = { household: doc.household, finances: doc.finances };
    const asset = newRealAsset("house", ctx, true);
    const debt = newDebt("personal-loan", ctx);
    const account = newAccount("taxable", ctx);
    doc.finances.realAssets.push(asset);
    doc.finances.debts.push(debt);
    doc.finances.accounts.push(account);
    const created = newFinanceReviews(doc, asset.id);
    expect(created.map((r) => r.source)).toEqual(["default", "default"]);
    asset.currentValue = 300000;
    asset.behaviour.maintenance = { kind: "percentOfValue", rate: 0.01 };
    asset.behaviour.propertyTax = {
      cost: { kind: "percentOfValue", rate: 0.01 },
      assessedValue: { kind: "marketValue" },
      reassessment: { kind: "auto" },
    };
    asset.behaviour.insurance = { kind: "amountPerYear", amount: { value: 400, basis: "real" } };
    const edited = reviewItems(doc, plan, f, created).find((x) => x.id === "asset")!.receipt;
    expect(edited.source).toBe("changed");
    const history = updateReviews(
      // An explicitly chosen set of costs replaces the blank defaults.
      created,
      edited,
      ...newFinanceReviews(doc, debt.id),
      ...newFinanceReviews(doc, account.id),
    ).map((r) => ({ ...r, reviewed: true }));
    const current = reviewItems(doc, plan, f, history);
    expect(current.filter((x) => x.receipt.reviewed).map((x) => x.id)).toEqual([
      "basis",
      "asset",
      "loan",
      "debt",
    ]);
    expect(current.find((x) => x.id === "basis")!.action.intent).toEqual({
      kind: "open-finance-item",
      item: "account",
      id: account.id,
    });
    expect(current.find((x) => x.id === "asset")!.text).toContain("6,400");
    asset.loan!.interest.apr = 0.06;
    expect(reviewItems(doc, plan, f, history).find((x) => x.id === "loan")!.receipt.reviewed).toBe(
      false,
    );
    plan.excludedIds = [asset.id];
    expect(reviewItems(doc, plan, f).some((x) => x.id === "asset")).toBe(false);
    plan.startingConditions = { kind: "snapshot", finances: doc.finances };
    expect(
      reviewItems(doc, plan, f).some((x) => x.action.intent.kind === "open-finance-item"),
    ).toBe(false);
  });
});
