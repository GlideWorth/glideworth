import { buildSimulationInput, simulate } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { compareMetrics, compareSeries } from "../src/features/compare/compare-model";
import { sameProjection } from "../src/features/plan-editor/preview/change-note";
import { FundingNote } from "../src/features/plan-editor/preview/plan-canvas";
import { periodPoints } from "../src/features/plan-editor/preview/time-axis";
import { buildEntityIndex, modeSeries } from "../src/features/results/model";
import { YearDetailSheet } from "../src/features/results/year-detail";
import { AMOUNT_MASK } from "../src/lib/format";
import { fundingGap } from "../src/lib/liquidity";
import { useUi } from "../src/stores/ui";

function projection() {
  const doc = createSampleDocument();
  const r = simulate(buildSimulationInput(doc, doc.plans[0]!.id));
  r.periods = r.periods.slice(0, 4);
  for (const [i, p] of r.periods.entries()) {
    const account = p.accounts[0]!;
    p.priceIndexStart = 2 + i;
    p.priceIndex = 3 + i;
    p.accounts = [
      {
        ...account,
        accountId: "bank",
        category: "cash",
        closing: 600,
        withdrawable: true,
        open: true,
      },
      {
        ...account,
        accountId: "broker",
        category: "taxable",
        closing: 3000,
        withdrawable: true,
        open: undefined,
      },
      {
        ...account,
        accountId: "locked",
        category: "cash",
        closing: 12000,
        withdrawable: i > 0,
        open: i >= 2,
      },
      {
        ...account,
        accountId: "never",
        category: "tax-deferred",
        closing: 6000,
        withdrawable: false,
        open: true,
      },
      {
        ...account,
        accountId: "empty",
        category: "cash",
        closing: 0,
        withdrawable: i > 0,
        open: true,
      },
    ];
    p.totals.shortfall = [200, 600, 80, 500][i]!;
    p.status = "shortfall";
  }
  return r;
}

describe("annual balance evidence", () => {
  it("reconciles both chart series and the real Compare outcome", () => {
    const r = projection();
    const points = periodPoints(r, "real", "withdrawableAccounts");
    expect(points[0]?.balances).toMatchObject({
      withdrawableCash: 200,
      withdrawableAccounts: 1200,
    });
    expect(points[0]?.value).toBe(1200);
    expect(compareSeries([r], "withdrawableAccounts", "real", "en-GB").values[0]).toEqual(
      points.map((p) => p.value),
    );
    expect(compareMetrics(r).endAccessibleReal).toBe(2600);
    expect(points.at(-1)?.value).toBe(2600);
    expect(compareSeries([r], "withdrawableAccounts", "nominal", "en-GB").values[0]).toEqual([
      3600, 3600, 15600, 15600,
    ]);
  });
  it("sums actual flows only up to the first period with access, keeping that period's residual separate", () => {
    const r = projection();
    expect(fundingGap(r, r.periods[0]!, "real")).toMatchObject({
      restricted: 6000,
      shortfall: 100,
      beforeAccess: 300,
      access: r.periods[2],
    });
    expect(fundingGap(r, r.periods[0]!, "nominal")).toMatchObject({
      restricted: 18000,
      beforeAccess: 800,
    });
    expect(fundingGap(r, r.periods[2]!, "real")).toMatchObject({
      restricted: 1200,
      access: null,
      beforeAccess: null,
    });
    r.periods[0]!.status = "ok";
    expect(fundingGap(r, r.periods[0]!, "real")).toBeNull();
    r.periods[1]!.accounts = [];
    expect(fundingGap(r, r.periods[1]!, "real")).toBeNull();
  });
  it("keeps separate closing months for two periods starting in the same year", () => {
    const r = projection();
    const [first, second] = r.periods;
    Object.assign(first!, { year: 2027, startMonth: "2027-02", months: 2 });
    Object.assign(second!, { year: 2027, startMonth: "2027-04", months: 12 });
    const series = compareSeries([r], "withdrawableCash", "real", "en-GB");
    expect(series.labels.slice(0, 2)).toEqual(["Mar 2027", "Mar 2028"]);
    expect(series.values[0]?.slice(0, 2)).toEqual([200, 150]);
    const other = structuredClone(r);
    other.periods[0]!.months = 1;
    const mixed = compareSeries([r, other], "withdrawableCash", "real", "fr-FR");
    expect(mixed.labels.slice(0, 2)).toEqual(["févr. 2027", "mars 2027"]);
    expect(mixed.values.map((row) => row.slice(0, 3))).toEqual([
      [null, 200, 150],
      [200, null, 150],
    ]);
    expect(compareSeries([r], "spending", "nominal", "en-GB").labels.slice(0, 2)).toEqual([
      "Feb 2027–Mar 2027",
      "Apr 2027–Mar 2028",
    ]);
  });
  it("keeps an edit that changes access alone", () => {
    const r = projection();
    const after = structuredClone(r);
    after.periods[0]!.accounts[1]!.withdrawable = false;
    expect(sameProjection(r, after)).toBe(false);
  });
});

afterEach(() => {
  cleanup();
  useUi.getState().setHideAmounts(false);
  useUi.getState().setBalanceMetric("netWorth");
});

it("shows gross balances, access dates and residual gaps without exposing amounts or account names in privacy mode", () => {
  const doc = createSampleDocument();
  doc.settings.locale = "en-GB";
  doc.settings.displayCurrency = "GBP";
  const index = buildEntityIndex(doc, doc.plans[0]);
  index.accounts.set("locked", { ...index.accounts.values().next().value!, name: "Reserve 99771" });
  const r = projection();
  Object.assign(r.periods[0]!.accounts[1]!, {
    opening: 3000,
    dividends: 900,
    dividendsReinvested: 0,
    growth: 0,
    fees: 0,
  });
  const first = r.periods[0]!;
  first.realAssets = [];
  first.totals.liquidNetWorth =
    first.accounts.reduce((sum, a) => (a.liquid ? sum + a.closing : sum), 0) - 2340;
  first.totals.netWorth = 21600 - 2340;
  first.debts = [
    { debtId: "loan", opening: 2400, payments: 180, interest: 120, forgiven: 0, closing: 2340 },
  ];
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  client.setQueryData(["workspace"], { doc, source: "sample" });
  useUi.getState().setBalanceMetric("withdrawableAccounts");
  render(
    <QueryClientProvider client={client}>
      <FundingNote result={r} basis="real" />
      <YearDetailSheet
        result={r}
        periodIndex={0}
        basis="real"
        index={index}
        onNavigate={() => {}}
        onClose={() => {}}
      />
    </QueryClientProvider>,
  );
  const sheet = screen.getByRole("dialog");
  const table = within(sheet).getByRole("table", { name: /account access/i });
  // The broker paid dividends out as income. Its balance didn't grow by that amount.
  const broker = within(table).getByRole("row", { name: /broker/ });
  expect(within(broker).getAllByRole("cell")[3]?.textContent).toBe("£0");
  // Deflate opening, payments and interest by 2, closing debt by 3.
  const debt = within(table).getByRole("row", { name: /^loan/ });
  expect(
    within(debt)
      .getAllByRole("cell")
      .slice(1)
      .map((cell) => cell.textContent),
  ).toEqual(["−£1,200", "£90", "−£60", "−£780"]);
  expect(table.textContent).toContain("Reserve 99771");
  expect(table.textContent).toContain("Withdrawals restricted");
  expect(table.textContent).toContain("Next access");
  expect(table.textContent).toContain("No later access");
  expect(sheet.textContent).toContain("£780 in applicable debt");
  expect(sheet.textContent).toContain("Withdrawable accounts£1,200");
  expect(sheet.textContent).toContain("Withdrawable cash£200");
  expect(sheet.textContent).toContain("£6,000");
  expect(sheet.textContent).toContain("£300");
  expect(sheet.textContent).toContain("£20 ");
  expect(sheet.textContent).toMatch(/taxes or penalties/i);
  act(() => useUi.getState().setHideAmounts(true));
  expect(document.body.textContent).not.toMatch(/99771|£[\d]/);
  expect(table.textContent).toContain(AMOUNT_MASK);
});

it("tracks a locked pension through the first access period, even if it is spent in full", () => {
  const owner = "me";
  const r = simulate({
    household: {
      id: "h",
      name: "Test",
      planningMode: "individual",
      people: [{ id: owner, name: "Test", role: "primary", birthMonth: "1980-01" }],
      location: { country: "XX" },
      currency: "GBP",
      locale: "en-GB",
    },
    finances: {
      asOf: "2027-01",
      accounts: [
        { id: "bank", name: "Bank", owner, type: "cash", balance: 600 },
        { id: "broker", name: "Broker", owner, type: "taxable", balance: 400 },
        {
          id: "pension",
          name: "Pension",
          owner,
          type: "uk-sipp",
          balance: 1500,
          behaviour: { withdrawals: { kind: "from", ref: { kind: "date", date: "2028-07" } } },
        },
      ],
    },
    plan: {
      id: "plan",
      householdId: "h",
      name: "Test",
      tax: { mode: "flat", flat: { ordinary: 0, capitalGains: 0, dividends: 0, local: 0 } },
      expenses: [
        {
          id: "cost",
          name: "Living costs",
          owner,
          type: "living",
          amount: { value: 2000 },
          frequency: "yearly",
          range: { start: { kind: "planStart" }, end: { kind: "planEnd" } },
        },
      ],
      assumptions: {
        inflation: { kind: "fixed", rate: 0 },
        stockReturn: { kind: "fixed", rate: 0 },
        bondReturn: { kind: "fixed", rate: 0 },
        cashReturn: { kind: "fixed", rate: 0 },
        dividendYield: { kind: "fixed", rate: 0 },
        bondYield: { kind: "fixed", rate: 0 },
        end: { kind: "ref", ref: { kind: "date", date: "2030-01" } },
      },
    },
  });
  expect(r.periods.map((p) => p.totals.shortfall)).toEqual([1000, 2000, 500]);
  expect(periodPoints(r, "nominal")[0]?.balances).toEqual({
    netWorth: 1500,
    liquidNetWorth: 0,
    withdrawableAccounts: 0,
    withdrawableCash: 0,
  });
  expect(fundingGap(r, r.periods[0]!, "real")).toMatchObject({
    restricted: 1500,
    beforeAccess: 3000,
    access: { year: 2029, totals: { shortfall: 500 } },
  });
  const assets = modeSeries(r, "assetsDebts", "real", buildEntityIndex(undefined, undefined), {
    theme: "light",
    surface: "#fff",
    negative: "#f00",
    ink: "#000",
  });
  expect(assets.series.find((s) => s.values[0] === 1500)?.name).toBe("Financial accounts");
});
