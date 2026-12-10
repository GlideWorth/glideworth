/**
 * Changing the currency of an item that already has amounts asks whether to convert them at the exchange rate
 * or keep the numbers as typed; it used to relabel them silently (£500,000 became AED 500,000 and net worth
 * jumped). A new, empty item just switches. Synthetic UK sample household (GBP) with invented rates.
 */
import type { GlideworthDocument, RealAsset } from "@glideworth/core";
import { createUkSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AssetSheet } from "../src/features/finances/asset-sheet";
import {
  loadDocument,
  resetEditorStore,
  useEditorStore,
} from "../src/features/plan-editor/state/doc-store";

afterEach(() => cleanup());

const HOUSE: RealAsset = {
  id: "house-test",
  name: "Test house",
  type: "house",
  owner: "joint",
  currentValue: 500_000,
  loan: {
    id: "loan-test",
    balance: 200_000,
    interest: { apr: 0.05, method: "compound", compounding: "monthly" },
    monthlyPayment: { value: 1_250.5, basis: "nominal" },
  },
  behaviour: {
    usage: "personal",
    appreciation: { kind: "inflation", plus: 0 },
    maintenance: { kind: "amountPerYear", amount: { value: 2_000, basis: "real" } },
    insurance: { kind: "none" },
    improvements: { kind: "none" },
    hoa: { kind: "none" },
    propertyTax: {
      cost: { kind: "amountPerYear", amount: { value: 1_500, basis: "real" } },
      assessedValue: { kind: "specific", amount: 300_000 },
      reassessment: { kind: "auto" },
    },
    liquidateIfNeeded: false,
    excludeLoanFromLiquidNetWorth: false,
  },
  archived: false,
};
const EMPTY: RealAsset = {
  ...HOUSE,
  id: "empty-test",
  name: "New asset",
  currentValue: 0,
  loan: undefined,
  behaviour: { ...HOUSE.behaviour, maintenance: { kind: "none" }, propertyTax: undefined },
};

let doc: GlideworthDocument;
beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => undefined;
  resetEditorStore();
  const base = createUkSampleDocument();
  doc = {
    ...base,
    finances: {
      ...base.finances,
      realAssets: [...base.finances.realAssets, HOUSE, EMPTY],
      // 1 AED = 0.2 GBP, so 1 GBP = 5 AED. No EUR rate.
      fxRates: [{ from: "AED", to: "GBP", rate: 0.2, annualDrift: 0 }],
    },
  };
  for (const p of doc.plans) p.assumptions.fxRates = undefined;
  loadDocument(doc, "sample");
});

function open(id: string) {
  const client = new QueryClient();
  client.setQueryData(["workspace"], { doc, source: "sample" });
  return render(
    <QueryClientProvider client={client}>
      <AssetSheet id={id} onClose={() => {}} />
    </QueryClientProvider>,
  );
}
const stored = (id: string) =>
  useEditorStore.getState().draft!.finances.realAssets.find((r) => r.id === id)!;

async function pick(currency: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Currency" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(`^${currency}`) }));
}

describe("changing an asset's currency", () => {
  it("asks, showing the rate and an example, and converts every amount in the asset's currency", async () => {
    open(HOUSE.id);
    await pick("AED");
    // Nothing changes until the person chooses.
    expect(stored(HOUSE.id).currency).toBeUndefined();
    const choice = screen.getByRole("group", { name: "Change currency from GBP to AED" });
    expect(choice.textContent).toMatch(/£500,000 becomes AED\s?2,500,000/);
    expect(choice.textContent).toContain("1 GBP = 5 AED");

    fireEvent.click(within(choice).getByRole("button", { name: "Convert to AED" }));
    const after = stored(HOUSE.id);
    expect(after.currency).toBe("AED");
    expect(after.currentValue).toBe(2_500_000);
    expect(after.loan?.balance).toBe(1_000_000);
    expect(after.loan?.monthlyPayment.value).toBe(6_252.5);
    expect(after.behaviour.maintenance).toEqual({
      kind: "amountPerYear",
      amount: { value: 10_000, basis: "real" },
    });
    // Rates, and the assessed value (always in the household currency), are left alone.
    expect(after.loan?.interest.apr).toBe(0.05);
    expect(after.behaviour.propertyTax?.assessedValue).toEqual({
      kind: "specific",
      amount: 300_000,
    });
    expect(screen.queryByRole("group", { name: /Change currency/ })).toBeNull();
  });

  it("keeps the numbers as typed when they were entered in the wrong currency", async () => {
    open(HOUSE.id);
    await pick("AED");
    fireEvent.click(screen.getByRole("button", { name: "Keep the numbers as typed" }));
    const after = stored(HOUSE.id);
    expect(after.currency).toBe("AED");
    expect(after.currentValue).toBe(500_000);
    expect(after.loan?.balance).toBe(200_000);
  });

  it("converts back into the household currency and leaves the currency unset", async () => {
    loadDocument(
      {
        ...doc,
        finances: {
          ...doc.finances,
          realAssets: doc.finances.realAssets.map((r) =>
            r.id === HOUSE.id ? { ...HOUSE, currency: "AED", currentValue: 2_500_000 } : r,
          ),
        },
      },
      "sample",
    );
    open(HOUSE.id);
    await pick("GBP");
    fireEvent.click(screen.getByRole("button", { name: "Convert to GBP" }));
    expect(stored(HOUSE.id).currentValue).toBe(500_000);
    expect("currency" in stored(HOUSE.id)).toBe(false);
  });

  it("without a rate, says so and asks for one instead of converting at 1", async () => {
    open(HOUSE.id);
    await pick("EUR");
    const choice = screen.getByRole("group", { name: "Change currency from GBP to EUR" });
    expect(choice.textContent).toContain("no exchange rate between GBP and EUR");
    expect(within(choice).getByRole("button", { name: "Convert to EUR" })).toHaveProperty(
      "disabled",
      true,
    );
    // The existing inline rate entry, saved to the household's rates; then converting works.
    const rate = within(choice).getByRole("textbox", { name: "GBP per EUR" });
    fireEvent.change(rate, { target: { value: "0.8" } });
    fireEvent.blur(rate);
    fireEvent.click(within(choice).getByRole("button", { name: "Save rate" }));
    const convert = screen.getByRole("button", { name: "Convert to EUR" });
    expect(convert).toHaveProperty("disabled", false);
    fireEvent.click(convert);
    expect(stored(HOUSE.id).currency).toBe("EUR");
    expect(stored(HOUSE.id).currentValue).toBe(625_000);
  });

  it("cancelling keeps the currency it had", async () => {
    open(HOUSE.id);
    await pick("AED");
    fireEvent.click(screen.getByRole("button", { name: "Keep the current currency" }));
    expect(screen.queryByRole("group", { name: /Change currency/ })).toBeNull();
    expect(stored(HOUSE.id).currency).toBeUndefined();
    expect(stored(HOUSE.id).currentValue).toBe(500_000);
  });

  it("a new, empty asset just switches, with no question", async () => {
    open(EMPTY.id);
    await pick("AED");
    expect(screen.queryByRole("group", { name: /Change currency/ })).toBeNull();
    expect(stored(EMPTY.id).currency).toBe("AED");
  });
});
