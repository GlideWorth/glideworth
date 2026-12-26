/** The Update balances sheet totals net worth as every other page does: converted, archived items left out. */
import type { GlideworthDocument } from "@glideworth/core";
import { createUkSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BalanceUpdate } from "../src/features/progress/progress-model";
import { UpdateBalancesSheet } from "../src/features/progress/update-balances-sheet";

afterEach(cleanup);

/** One pound account of 1,000, one dollar account of 500 and an archived account; nothing else. */
function household(usdToGbp?: number): GlideworthDocument {
  const doc = createUkSampleDocument();
  const like = doc.finances.accounts[0]!;
  doc.finances.accounts = [
    { ...like, id: "gbp", name: "Pounds", balance: 1_000 },
    { ...like, id: "usd", name: "Dollars", balance: 500, currency: "USD" },
    { ...like, id: "old", name: "Closed", balance: 70_000, archived: true },
  ];
  doc.finances.realAssets = [];
  doc.finances.debts = [];
  doc.finances.fxRates = usdToGbp
    ? [{ from: "USD", to: "GBP", rate: usdToGbp, annualDrift: 0 }]
    : [];
  return doc;
}

function open(doc: GlideworthDocument) {
  const onSubmit = vi.fn<(u: BalanceUpdate) => Promise<void>>(async () => {});
  const qc = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  qc.setQueryData(["workspace"], { doc, source: "sample" });
  render(
    <QueryClientProvider client={qc}>
      <UpdateBalancesSheet open onOpenChange={() => {}} doc={doc} onSubmit={onSubmit} />
    </QueryClientProvider>,
  );
  return onSubmit;
}
const footer = () => screen.getByText(/changed · net worth/).textContent;
const type = (name: string, value: string) => {
  const input = screen.getByLabelText(`${name} balance`);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

describe("UpdateBalancesSheet", () => {
  it("converts a foreign account in the total and in the change", async () => {
    const onSubmit = open(household(0.8));
    expect(footer()).toContain("£1,400");
    type("Dollars", "600");
    expect(footer()).toContain("£1,480");
    expect(footer()).toContain("£80");
    fireEvent.click(screen.getByRole("button", { name: "Save and record snapshot" }));
    // What is saved is the balance in the account's own currency, and only what changed.
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({
      accounts: [{ accountId: "usd", balance: 600 }],
      realAssets: [],
      debts: [],
    });
  });

  it("leaves out a currency with no rate and says so", () => {
    open(household());
    expect(footer()).toContain("£1,000");
    expect(footer()).toContain("USD has no exchange rate to GBP");
  });
});
