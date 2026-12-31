/**
 * A property in another currency: its loan is stored and simulated in the property's currency
 * (engine: realAssets.ts loanPayments converts the payment with the asset's FX rate), so every
 * money field and hint for the loan must show that currency, not the household's.
 */
import { type Debt, type GlideworthDocument, RealAsset } from "@glideworth/core";
import { createUkSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AssetSheet } from "../src/features/finances/asset-sheet";
import { DebtSheet } from "../src/features/finances/debt-sheet";
import { loadDocument, resetEditorStore } from "../src/features/plan-editor/state/doc-store";

afterEach(() => {
  cleanup();
});

const FLAT: RealAsset = {
  id: "flat-dubai",
  name: "Marina flat",
  type: "house",
  owner: "joint",
  currentValue: 1_500_000,
  currency: "AED",
  loan: {
    id: "loan-flat",
    balance: 1_000_000,
    interest: { apr: 0.06, method: "compound", compounding: "monthly" },
    // Below the 5,000/mo interest: the "doesn't cover interest" hint shows.
    monthlyPayment: { value: 4_000, basis: "nominal" },
  },
  behaviour: {
    usage: "investment",
    appreciation: { kind: "inflation", plus: 0 },
    maintenance: { kind: "amountPerYear", amount: { value: 6_000, basis: "real" } },
    insurance: { kind: "none" },
    improvements: { kind: "none" },
    hoa: { kind: "none" },
    liquidateIfNeeded: false,
    excludeLoanFromLiquidNetWorth: false,
  },
  archived: false,
};

const CARD: Debt = {
  id: "card-eur",
  name: "Euro card",
  type: "credit-card",
  owner: "joint",
  balance: 3_000,
  interest: { apr: 0.2, method: "compound", compounding: "monthly" },
  monthlyPayment: { value: 40, basis: "nominal" },
  currency: "EUR",
  behaviour: {
    paymentsStart: { kind: "planStart", offsetMonths: 0 },
    payFrom: { kind: "auto" },
    interestTaxDeductible: false,
  },
  archived: false,
};

let doc: GlideworthDocument;

beforeEach(() => {
  // jsdom has no scrollIntoView; the currency picker (a Radix select) calls it when it opens.
  Element.prototype.scrollIntoView ??= () => undefined;
  resetEditorStore();
  const base = createUkSampleDocument();
  doc = {
    ...base,
    finances: {
      ...base.finances,
      realAssets: [...base.finances.realAssets, FLAT],
      debts: [...base.finances.debts, CARD],
    },
  };
  loadDocument(doc, "sample");
});

function withWorkspace(ui: React.ReactNode) {
  const client = new QueryClient();
  client.setQueryData(["workspace"], { doc, source: "sample" });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

/** The symbol drawn inside a money input (the prefix next to the textbox). */
function prefixOf(label: string): string {
  const input = screen.getByRole("textbox", { name: label });
  return input.parentElement!.textContent!.trim();
}

describe("a foreign-currency asset's loan in a GBP household", () => {
  it("shows the asset's currency on the loan fields and hint, and follows the currency picker", async () => {
    expect(doc.household.currency).toBe("GBP");
    withWorkspace(<AssetSheet id={FLAT.id} onClose={() => {}} />);

    expect(prefixOf("Balance outstanding")).toBe("AED");
    expect(prefixOf("Monthly payment")).toBe("AED");
    const hint = screen.getByText(/Payment doesn’t cover interest/);
    expect(hint.textContent).toMatch(/AED\s?5,000/);
    expect(hint.textContent).not.toContain("£");
    // Running costs entered as amounts are in the asset's currency too.
    const maintenance = screen.getByText("Maintenance").closest("div")!.parentElement!;
    expect(within(maintenance).getAllByText("AED").length).toBeGreaterThan(0);

    // Switch the asset to euros in the same form: every loan figure follows at once.
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Currency" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: /^EUR/ }));
    // The amounts were typed in the wrong currency: keep them (the sheet asks, since the asset has amounts).
    fireEvent.click(screen.getByRole("button", { name: "Keep the numbers as typed" }));
    expect(prefixOf("Balance outstanding")).toBe("€");
    expect(prefixOf("Monthly payment")).toBe("€");
    expect(screen.getByText(/Payment doesn’t cover interest/).textContent).toMatch(/€5,000/);

    // Back to the household currency.
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Currency" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: /^GBP/ }));
    fireEvent.click(screen.getByRole("button", { name: "Keep the numbers as typed" }));
    expect(prefixOf("Balance outstanding")).toBe("£");
    expect(screen.getByText(/Payment doesn’t cover interest/).textContent).toMatch(/£5,000/);
  });
});

describe("a foreign-currency debt in a GBP household", () => {
  it("shows the debt's currency on its balance and payment", () => {
    withWorkspace(<DebtSheet id={CARD.id} onClose={() => {}} />);
    expect(prefixOf("Balance outstanding")).toBe("€");
    expect(prefixOf("Monthly payment")).toBe("€");
    expect(screen.getByText(/Payment doesn’t cover interest/).textContent).toMatch(/€50/);
  });
});

it("shows annual automatic costs and rent in the asset currency before opening more options", () => {
  const asset = doc.finances.realAssets.find((a) => a.id === FLAT.id)!;
  const rental = {
    enabled: true,
    income: { kind: "percentOfValue", rate: 0.04 },
    occupancy: 0.8,
    rentedShare: 0.5,
    management: { kind: "percentOfValue", rate: 0.1 },
  };
  const { behaviour } = RealAsset.parse({ ...asset, behaviour: { ...asset.behaviour, rental } });
  loadDocument(
    { ...doc, finances: { ...doc.finances, realAssets: [{ ...asset, behaviour }] } },
    "sample",
  );
  withWorkspace(<AssetSheet id={FLAT.id} onClose={() => {}} />);
  const summary = screen.getByLabelText("Automatic annual cash flows");
  expect(summary.textContent).toMatch(/Maintenance.*6,000/);
  expect(summary.textContent).toMatch(/Rent.*24,000/);
  expect(summary.textContent).toMatch(/Management.*2,400/);
  expect(summary.textContent).not.toContain("£");
});

it("shows the impact and basis of assumed housing costs and removes only the chosen duplicate", () => {
  const home = RealAsset.parse({
    ...FLAT,
    loan: undefined,
    currency: undefined,
    currentValue: 850000,
    behaviour: {
      usage: "primary-residence",
      maintenance: { kind: "percentOfValue", rate: 0.01 },
      insurance: { kind: "amountPerYear", amount: { value: 400, basis: "real" } },
      propertyTax: { cost: { kind: "percentOfValue", rate: 0.01 } },
    },
  });
  loadDocument({ ...doc, finances: { ...doc.finances, realAssets: [home] } }, "sample");
  withWorkspace(<AssetSheet id={home.id} onClose={() => {}} />);
  const summary = screen.getByLabelText("Automatic annual cash flows");
  expect(summary.textContent).toContain("£17,400");
  expect(summary.textContent).toContain("1% of market value");
  fireEvent.click(within(summary).getByText("Already in your budget?"));
  fireEvent.click(within(summary).getByRole("button", { name: "Remove automatic property tax" }));
  expect(summary.textContent).toContain("£8,900");
  expect(summary.textContent).toContain("Maintenance");
  expect(summary.textContent).toContain("Insurance");
  expect(summary.textContent).not.toContain("Property tax per year");
});
