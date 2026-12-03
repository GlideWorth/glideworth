/**
 * Current-finance totals in get_plan_summary and get_household for a multi-currency household: every foreign
 * account, real asset (with its loan) and debt is converted into the household currency, archived items are left
 * out, and a missing rate is reported. Synthetic data only (the UK sample plus invented foreign items).
 */
import type { GlideworthDocument } from "@glideworth/core";
import { createUkSampleDocument, UK_SAMPLE_PLAN_ID } from "@glideworth/core/samples";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp/server.js";
import { type Harness, setup } from "./helpers.js";

// oxlint-disable-next-line typescript/no-explicit-any -- tool payloads are untyped JSON that tests probe freely
type Json = any;
let h: Harness;
const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close().catch(() => {})));
  h?.close();
});

async function client(): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer({
    services: h.services,
    scopes: ["read", "simulate"],
    canWrite: false,
    actor: { kind: "mcp", label: "mcp-test" },
  });
  await server.connect(b);
  const c = new Client({ name: "t", version: "0" });
  await c.connect(a);
  clients.push(c);
  return c;
}

type Result = { content: { text: string }[]; isError?: boolean };
async function call(c: Client, name: string, args: Record<string, unknown> = {}): Promise<Json> {
  const res = (await c.callTool({ name, arguments: args })) as Result;
  expect(res.isError).toBeFalsy();
  return JSON.parse(res.content[0]!.text);
}

const loan = (id: string, balance: number) => ({
  id,
  balance,
  interest: { apr: 0.05, method: "compound" as const, compounding: "monthly" as const },
  monthlyPayment: { value: 500, basis: "nominal" as const },
});

/**
 * The UK sample (GBP; its accounts sum to £251,000) plus, in other currencies:
 * AED 100,000 savings, USD 50,000 savings, an AED 2,000,000 flat with an AED 500,000 loan and a USD 10,000 loan;
 * and one archived GBP item of each kind, which no total may count.
 * Rates: AED->GBP 0.2 (direct pair), GBP->USD 1.25 (so USD->GBP 0.8 through the inverse pair).
 */
function multiCurrencyDocument(withUsdRate = true): GlideworthDocument {
  const doc = createUkSampleDocument();
  const owner = doc.household.people[0]!.id;
  const f = doc.finances as Json;
  // The hand-computed totals below start from this.
  expect(doc.finances.accounts.reduce((s, a) => s + a.balance, 0)).toBe(251_000);
  f.accounts.push(
    {
      id: "acc-aed",
      name: "Dirham savings",
      type: "savings",
      owner,
      balance: 100_000,
      currency: "AED",
    },
    {
      id: "acc-usd",
      name: "Dollar savings",
      type: "savings",
      owner,
      balance: 50_000,
      currency: "USD",
    },
    {
      id: "acc-old",
      name: "Closed savings",
      type: "savings",
      owner,
      balance: 999_999,
      archived: true,
    },
  );
  f.realAssets = [
    {
      id: "ra-flat",
      name: "Flat abroad",
      type: "house",
      owner,
      currentValue: 2_000_000,
      loan: loan("loan-flat", 500_000),
      currency: "AED",
      country: "AE",
    },
    {
      id: "ra-old",
      name: "Sold house",
      type: "house",
      owner,
      currentValue: 777_777,
      loan: loan("loan-old", 111_111),
      archived: true,
    },
  ];
  f.debts = [
    {
      id: "debt-usd",
      name: "Dollar loan",
      type: "personal-loan",
      owner,
      balance: 10_000,
      currency: "USD",
      interest: { apr: 0.07, method: "compound", compounding: "monthly" },
      monthlyPayment: { value: 300, basis: "nominal" },
    },
    {
      id: "debt-old",
      name: "Repaid loan",
      type: "personal-loan",
      owner,
      balance: 55_555,
      archived: true,
      interest: { apr: 0.07, method: "compound", compounding: "monthly" },
      monthlyPayment: { value: 300, basis: "nominal" },
    },
  ];
  f.fxRates = [
    { from: "AED", to: "GBP", rate: 0.2, annualDrift: 0 },
    ...(withUsdRate ? [{ from: "GBP", to: "USD", rate: 1.25, annualDrift: 0 }] : []),
  ];
  return doc;
}

function load(doc: GlideworthDocument) {
  h = setup({ realEngine: true, seed: false });
  h.services.households.importDocument(doc, { kind: "system", label: "test" });
  return doc.household.id;
}

describe("current-finance totals in the household currency", () => {
  it("get_plan_summary converts every foreign item, skips archived ones and agrees with get_household", async () => {
    const householdId = load(multiCurrencyDocument());
    const c = await client();
    const summary = await call(c, "get_plan_summary", { planId: UK_SAMPLE_PLAN_ID });
    const household = await call(c, "get_household", { householdId });

    // By hand: accounts 251,000 + 100,000 x 0.2 + 50,000 x 0.8 = 311,000; flat 2,000,000 x 0.2 = 400,000;
    // liabilities 500,000 x 0.2 + 10,000 x 0.8 = 108,000; net worth 311,000 + 400,000 - 108,000 = 603,000.
    expect(summary.finances).toMatchObject({
      householdId,
      currency: "GBP",
      accounts: 311_000,
      realAssets: 400_000,
      liabilities: 108_000,
      netWorth: 603_000,
    });
    expect(summary.finances.missingFxRates).toBeUndefined();

    expect(household.currency).toBe("GBP");
    expect(household.totals).toEqual({
      accounts: summary.finances.accounts,
      realAssets: summary.finances.realAssets,
      liabilities: summary.finances.liabilities,
    });
    expect(household.missingFxRates).toBeUndefined();

    // Rows: archived items are hidden, and a foreign-currency row names its currency; a base-currency row does not.
    expect(household.realAssets).toEqual([
      expect.objectContaining({ id: "ra-flat", value: 2_000_000, loan: 500_000, currency: "AED" }),
    ]);
    expect(household.debts).toEqual([
      expect.objectContaining({ id: "debt-usd", balance: 10_000, currency: "USD" }),
    ]);
    const accounts = Object.fromEntries(household.accounts.map((a: Json) => [a.id, a]));
    expect(accounts["acc-aed"].currency).toBe("AED");
    expect(accounts["acc-usd"].currency).toBe("USD");
    expect(accounts["uk-cash"].currency).toBeUndefined();
    expect(accounts["acc-old"]).toBeUndefined();

    // The projection converts with the same rates: its first year's net worth (2026, about 612,000 after a
    // year of saving and growth) is within a few per cent of today's. The unconverted sum was 1,891,000.
    expect(summary.outcome.error).toBeUndefined();
    const firstYear = summary.outcome.years[0].netWorth;
    expect(firstYear / summary.finances.netWorth).toBeGreaterThan(0.95);
    expect(firstYear / summary.finances.netWorth).toBeLessThan(1.1);
  });

  it("reports a missing rate in both tools and counts that currency at 1, as get_household always has", async () => {
    const householdId = load(multiCurrencyDocument(false));
    const c = await client();
    const summary = await call(c, "get_plan_summary", { planId: UK_SAMPLE_PLAN_ID });
    const household = await call(c, "get_household", { householdId });

    // USD now has no rate: 50,000 and 10,000 count as 50,000 and 10,000.
    expect(summary.finances).toMatchObject({
      currency: "GBP",
      accounts: 251_000 + 20_000 + 50_000,
      realAssets: 400_000,
      liabilities: 100_000 + 10_000,
      netWorth: 321_000 + 400_000 - 110_000,
      missingFxRates: ["USD"],
    });
    expect(household.missingFxRates).toEqual(["USD"]);
    expect(household.totals).toEqual({
      accounts: summary.finances.accounts,
      realAssets: summary.finances.realAssets,
      liabilities: summary.finances.liabilities,
    });
  });
});
