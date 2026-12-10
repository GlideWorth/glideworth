/**
 * The shared "convert an item into another currency" step: the API's convertCurrency operation and the web
 * app's currency choice both call it. Synthetic figures.
 */
import { describe, expect, it } from "vitest";
import {
  convertItemMoney,
  fxRateBetween,
  hasItemCurrencyMoney,
  IncomeEvent,
  RealAsset,
} from "../src/index.js";

const amount = (value: number) => ({ value, basis: "real" as const });

const flat = RealAsset.parse({
  id: "flat",
  name: "Flat",
  type: "house",
  owner: "p1",
  currency: "GBP",
  currentValue: 500_000,
  purchasePrice: 320_000,
  loan: {
    id: "loan",
    balance: 210_000,
    interest: { apr: 0.045 },
    monthlyPayment: { value: 1450.5, basis: "nominal" },
    termEnd: { kind: "planStart", offsetMonths: 240 },
  },
  behaviour: {
    maintenance: { kind: "amountPerYear", amount: amount(2000) },
    insurance: { kind: "percentOfValue", rate: 0.002 },
    propertyTax: {
      cost: { kind: "amountPerYear", amount: amount(1800) },
      assessedValue: { kind: "specific", amount: 400_000 },
    },
  },
});

describe("convertItemMoney", () => {
  it("converts a property's value, purchase price, loan balance and payment and its amount costs", () => {
    const { item, converted } = convertItemMoney("realAsset", flat, 4.68);
    expect(item.currentValue).toBe(2_340_000);
    expect(item.purchasePrice).toBe(1_497_600);
    expect(item.loan?.balance).toBe(982_800);
    // Rounded to the cent.
    expect(item.loan?.monthlyPayment.value).toBe(6788.34);
    expect(item.behaviour?.maintenance).toEqual({ kind: "amountPerYear", amount: amount(9360) });
    expect(converted.map((c) => c.at)).toContain("loan.balance");
  });

  it("leaves rates, household-currency amounts, the currency and the original item alone", () => {
    const { item } = convertItemMoney("realAsset", flat, 4.68);
    expect(item.loan?.interest).toEqual(flat.loan?.interest);
    expect(item.behaviour?.insurance).toEqual(flat.behaviour?.insurance);
    // The assessed value is read in the household currency.
    expect(item.behaviour?.propertyTax?.assessedValue).toEqual({
      kind: "specific",
      amount: 400_000,
    });
    expect(item.currency).toBe("GBP");
    expect(flat.currentValue).toBe(500_000);
    expect(flat.loan?.balance).toBe(210_000);
  });

  it("converts an income's amount, its cap and a schedule of amounts, not a schedule of multipliers", () => {
    const base = {
      id: "salary",
      name: "Salary",
      owner: "p1",
      type: "salary",
      currency: "GBP",
      amount: amount(60_000),
      frequency: "yearly",
      range: { start: { kind: "planStart" }, end: { kind: "planEnd" } },
      changeLimit: { max: 90_000 },
    };
    const withAmounts = IncomeEvent.parse({
      ...base,
      change: {
        kind: "schedule",
        valueKind: "amount",
        points: [{ at: { kind: "planStart", offsetMonths: 12 }, value: 65_000 }],
      },
    });
    const out = convertItemMoney("income", withAmounts, 2).item;
    expect(out.amount.value).toBe(120_000);
    expect(out.changeLimit?.max).toBe(180_000);
    expect(out.change).toMatchObject({ points: [{ value: 130_000 }] });

    const withMultipliers = IncomeEvent.parse({
      ...base,
      change: {
        kind: "schedule",
        valueKind: "multiplier",
        points: [{ at: { kind: "planStart", offsetMonths: 12 }, value: 1.1 }],
      },
    });
    expect(convertItemMoney("income", withMultipliers, 2).item.change).toMatchObject({
      points: [{ value: 1.1 }],
    });
  });
});

describe("hasItemCurrencyMoney", () => {
  it("is true for an item with amounts and false for a new, empty one", () => {
    expect(hasItemCurrencyMoney("realAsset", flat)).toBe(true);
    expect(hasItemCurrencyMoney("debt", { id: "d", balance: 0 })).toBe(false);
    expect(hasItemCurrencyMoney("account", { id: "a", balance: 0, costBasis: 0 })).toBe(false);
  });
});

describe("fxRateBetween", () => {
  const rates = [
    { from: "GBP", to: "USD", rate: 1.25 },
    { from: "AED", to: "USD", rate: 0.25 },
  ];
  it("goes through the base currency when there is no direct pair, and never falls back to 1", () => {
    expect(fxRateBetween(rates, "GBP", "AED", "USD")).toBe(5);
    expect(fxRateBetween(rates, "USD", "GBP", "USD")).toBe(0.8);
    expect(fxRateBetween(rates, "GBP", "EUR", "USD")).toBeNull();
  });
});
