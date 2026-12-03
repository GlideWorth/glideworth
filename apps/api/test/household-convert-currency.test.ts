/**
 * Moving a household item into another currency: `convertCurrency` converts every amount held in the item's
 * currency (and nothing else), a plain `update` of `currency` warns about the amounts it leaves, and the main
 * plan's outcome does not move when only the currency an item is held in changes. Synthetic sample household
 * (USD) with invented EUR / GBP rates.
 */
import { Account, Debt, RealAsset } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { z } from "zod";
import { afterEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp/server.js";
import { planHouseholdChanges } from "../src/services/household-changes.js";
import {
  type ConvertibleKind,
  HOUSEHOLD_CURRENCY_MONEY,
  ITEM_CURRENCY_MONEY,
} from "../src/services/item-money.js";
import { type Harness, setup } from "./helpers.js";

// oxlint-disable-next-line typescript/no-explicit-any -- tool payloads and fixtures are untyped JSON probed freely
type Json = any;
let h: Harness;
let c: Client;
afterEach(async () => {
  await c?.close().catch(() => {});
  h?.close();
});
const actor = { kind: "system" as const, label: "test" };

async function connect(realEngine = false): Promise<void> {
  h = setup({ realEngine });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer({
    services: h.services,
    scopes: ["read", "simulate", "write"],
    canWrite: true,
    actor: { kind: "mcp", label: "mcp-test" },
  });
  await server.connect(b);
  c = new Client({ name: "t", version: "0" });
  await c.connect(a);
  // 1 EUR = 1.25 USD (so USD -> EUR uses the inverse pair), 1 GBP = 1.5 USD.
  h.services.households.upsertFx(
    "hh-sample",
    { from: "EUR", to: "USD", rate: 1.25 },
    undefined,
    actor,
  );
  h.services.households.upsertFx(
    "hh-sample",
    { from: "GBP", to: "USD", rate: 1.5 },
    undefined,
    actor,
  );
}

type Result = { content: { text: string }[]; isError?: boolean };
async function call(name: string, args: Record<string, unknown>): Promise<Json> {
  const res = (await c.callTool({ name, arguments: args })) as Result;
  const text = res.content[0]!.text;
  if (res.isError && !text.startsWith("{")) return { isError: true, text };
  const body = JSON.parse(text);
  return res.isError ? { isError: true, ...body } : body;
}
const preview = (operations: unknown[]) =>
  call("preview_household_change", { householdId: "hh-sample", operations });
async function apply(operations: unknown[]): Promise<Json> {
  const p = await preview(operations);
  if (p.isError) return p;
  return call("apply_household_change", {
    householdId: "hh-sample",
    operations,
    householdVersion: p.householdVersion,
  });
}
const convert = (kind: string, id: string, to: string, extra: Record<string, unknown> = {}) => ({
  action: "convertCurrency",
  kind,
  id,
  to,
  ...extra,
});
const finances = () => h.services.households.get("hh-sample").finances as Json;
const item = (list: "accounts" | "realAssets" | "debts", id: string) =>
  finances()[list].find((x: Json) => x.id === id);

// ------------------------------------------------------------------------------------------ the field lists
/** Every numeric path in a schema, in the item-money notation (`[]` for array elements, `*` for record values). */
function numericPaths(schema: z.ZodType, prefix = "", out = new Set<string>()): Set<string> {
  const def = (schema as Json)._zod.def;
  const sub = (s: z.ZodType, p: string) => numericPaths(s, p, out);
  switch (def.type) {
    case "number":
      out.add(prefix);
      break;
    case "object":
      for (const [k, v] of Object.entries(def.shape))
        sub(v as z.ZodType, prefix ? `${prefix}.${k}` : k);
      break;
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "readonly":
    case "catch":
    case "nonoptional":
      sub(def.innerType, prefix);
      break;
    case "pipe":
      sub(def.in, prefix);
      break;
    case "union":
      for (const o of def.options) sub(o, prefix);
      break;
    case "array":
      sub(def.element, `${prefix}[]`);
      break;
    case "record":
      sub(def.valueType, `${prefix}.*`);
      break;
    case "intersection":
      sub(def.left, prefix);
      sub(def.right, prefix);
      break;
    case "lazy":
      sub(def.getter(), prefix);
      break;
    case "string":
    case "enum":
    case "literal":
    case "boolean":
      break;
    default:
      throw new Error(`numericPaths: unhandled zod type ${def.type} at ${prefix}`);
  }
  return out;
}

/** Numbers that are not money: rates, shares, ages, month offsets, years, counts. */
const NOT_MONEY_SUFFIX = /(^|\.)(rate|apr|offsetMonths|age)$/;
const NOT_MONEY: Record<ConvertibleKind, string[]> = {
  account: [
    "behaviour.growth.startYear",
    "behaviour.growth.loopYear",
    "behaviour.growth.modifier",
    "behaviour.dividends.yield.startYear",
    "behaviour.dividends.yield.loopYear",
    "behaviour.dividends.yield.modifier",
    "behaviour.dividends.qualifiedShare",
    "behaviour.bondAllocation.share",
    "behaviour.bondAllocation.points[].value",
    "behaviour.earlyWithdrawal.qualifiedAge",
    "behaviour.earlyWithdrawal.penaltyRate",
    "behaviour.sepp.interestRate",
    "behaviour.taxFreeWithdrawalShare",
  ],
  realAsset: [
    "behaviour.appreciation.plus",
    "behaviour.propertyTax.reassessment.maxGrowth",
    "behaviour.rental.occupancy",
    "behaviour.rental.rentedShare",
    "behaviour.sale.brokerFeeRate",
    "behaviour.sale.gainReduction",
    "behaviour.recurrence.yearsBetween",
    "behaviour.recurrence.scalingRate",
  ],
  debt: [],
};
const SCHEMAS: Record<ConvertibleKind, z.ZodType> = {
  account: Account,
  realAsset: RealAsset,
  debt: Debt,
};

describe("money fields of accounts, real assets and debts", () => {
  it.each(["account", "realAsset", "debt"] as const)(
    "every number in the %s schema is placed: in the item's currency, in the household currency, or not money",
    (kind) => {
      const converted = ITEM_CURRENCY_MONEY[kind].map((m) => m.path);
      const kept = HOUSEHOLD_CURRENCY_MONEY[kind].map((m) => m.path);
      const placed = new Set([...converted, ...kept, ...NOT_MONEY[kind]]);
      const numbers = [...numericPaths(SCHEMAS[kind])];
      // A new numeric field fails here until it is added to one of the lists.
      expect(numbers.filter((p) => !placed.has(p) && !NOT_MONEY_SUFFIX.test(p))).toEqual([]);
      // And no list names a field that does not exist (a rename would otherwise go unnoticed).
      expect([...placed].filter((p) => !numbers.includes(p))).toEqual([]);
      expect(converted.filter((p) => kept.includes(p))).toEqual([]);
    },
  );

  /** Every numeric leaf of a value, by concrete path. */
  const leaves = (v: unknown, at = "", out = new Map<string, number>()) => {
    if (typeof v === "number") out.set(at, v);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) leaves(x, at ? `${at}.${k}` : k, out);
    return out;
  };
  const amount = (value: number) => ({ value, basis: "real" });

  it("a fully populated item: each amount in its currency is converted at the rate, every other number is not", () => {
    const doc = createSampleDocument();
    const owner = doc.household.people[0]!.id;
    const f = doc.finances as Json;
    f.fxRates = [{ from: "EUR", to: "USD", rate: 0.5, annualDrift: 0 }];
    f.accounts = [
      {
        id: "a1",
        name: "Full account",
        type: "roth-ira",
        owner,
        balance: 1000.01,
        costBasis: 800,
        contributionBasis: 600,
        behaviour: {
          growth: { kind: "fixed", rate: 0.05 },
          fees: { kind: "amount", amount: amount(120) },
          distributions: { kind: "required", rule: "us-rmd", alreadyTakenThisYear: 300 },
          sepp: { method: "custom", customAmount: amount(900), interestRate: 0.05 },
          taxFreeWithdrawalShare: 0.25,
        },
      },
    ];
    f.realAssets = [
      {
        id: "r1",
        name: "Full property",
        type: "rental-property",
        owner,
        currentValue: 300_000,
        purchasePrice: 200_000,
        loan: {
          id: "l1",
          balance: 150_000,
          interest: { apr: 0.05 },
          monthlyPayment: { value: 1200, basis: "nominal" },
          termEnd: { kind: "planStart", offsetMonths: 240 },
        },
        valuations: [
          { month: "2015-04", value: 180_000 },
          { month: "2020-01", value: 240_000 },
        ],
        behaviour: {
          appreciation: {
            kind: "schedule",
            valueKind: "amount",
            points: [{ at: { kind: "planStart", offsetMonths: 12 }, value: 310_000 }],
          },
          appreciationLimit: { max: 900_000, min: 100_000 },
          propertyTax: {
            cost: { kind: "amountPerYear", amount: amount(3000) },
            assessedValue: { kind: "specific", amount: 250_000 },
            reassessment: { kind: "capped", maxGrowth: 0.02 },
          },
          maintenance: { kind: "amountPerYear", amount: amount(2000) },
          insurance: { kind: "amountPerMonth", amount: amount(90) },
          improvements: { kind: "amountPerYear", amount: amount(500) },
          hoa: { kind: "amountPerMonth", amount: amount(150) },
          rental: {
            enabled: true,
            income: { kind: "amountPerMonth", amount: amount(1800) },
            occupancy: 0.9,
            management: { kind: "amountPerYear", amount: amount(1000) },
            taxSettings: { buildingValue: 120_000 },
          },
          sale: { at: { kind: "planStart", offsetMonths: 120 }, brokerFeeRate: 0.05 },
        },
      },
    ];
    f.debts = [
      {
        id: "d1",
        name: "Full debt",
        type: "personal-loan",
        owner,
        balance: 10_000,
        interest: { apr: 0.07 },
        monthlyPayment: { value: 300, basis: "nominal" },
        behaviour: {
          monthlyPaymentOverride: { value: 350, basis: "nominal" },
          balanceChange: { rate: -0.01, min: 1000, max: 20_000 },
        },
      },
    ];
    const current = { household: doc.household, finances: doc.finances };
    const ops = [
      { action: "convertCurrency", kind: "account", id: "a1", to: "EUR" },
      { action: "convertCurrency", kind: "realAsset", id: "r1", to: "EUR" },
      { action: "convertCurrency", kind: "debt", id: "d1", to: "EUR" },
    ] as const;
    const parsed = planHouseholdChanges(current, [], []).finances;
    const out = planHouseholdChanges(current, [...ops], []);
    for (const [kind, list, id] of [
      ["account", "accounts", "a1"],
      ["realAsset", "realAssets", "r1"],
      ["debt", "debts", "d1"],
    ] as const) {
      const before = (parsed[list] as Json[]).find((x) => x.id === id);
      const after = (out.finances[list] as Json[]).find((x) => x.id === id);
      expect(after.currency).toBe("EUR");
      const b = leaves(before);
      const a = leaves(after);
      const pattern = (p: string) =>
        new RegExp(`^${p.replaceAll(".", "\\.").replaceAll("[]", "\\.\\d+")}$`);
      const moneyPaths = ITEM_CURRENCY_MONEY[kind].map((m) => pattern(m.path));
      let converted = 0;
      for (const [path, v] of b) {
        if (moneyPaths.some((re) => re.test(path))) {
          converted++;
          // 1 USD = 2 EUR, to the cent.
          expect(a.get(path), path).toBe(Math.round(v * 2 * 100) / 100);
        } else expect(a.get(path), path).toBe(v);
      }
      // The fixture really holds every amount in the item's currency.
      for (const re of moneyPaths)
        expect(
          [...b.keys()].some((p) => re.test(p)),
          `${kind} fixture lacks ${re}`,
        ).toBe(true);
      expect(converted).toBeGreaterThan(0);
    }
    // The amounts always read in the household currency are named as left alone.
    expect(out.changes[0]).toContain("behaviour.fees.amount.value USD 120");
    expect(out.changes[1]).toContain("behaviour.rental.taxSettings.buildingValue USD 120,000");
    expect(out.changes[2]).toContain("behaviour.balanceChange.max USD 20,000");
  });
});

// ------------------------------------------------------------------------------------------ the operation
describe("convertCurrency", () => {
  it("converts an account's balance and cost basis through the inverse pair, and describes it", async () => {
    await connect();
    const before = item("accounts", "acc-brokerage");
    const p = await preview([convert("account", "acc-brokerage", "EUR")]);
    expect(p.isError).toBeUndefined();
    expect(p.warnings).toBeUndefined();
    expect(p.changes[0]).toBe(
      `Convert account "${before.name}" (acc-brokerage) from USD to EUR at 0.8 EUR per USD (household FX rates), rounded to 2 decimals: balance USD ${before.balance.toLocaleString("en-US")} -> EUR ${(before.balance * 0.8).toLocaleString("en-US")}; costBasis USD 118,000 -> EUR 94,400`,
    );
    const out = await apply([convert("account", "acc-brokerage", "EUR")]);
    expect(out.applied).toBe(true);
    expect(item("accounts", "acc-brokerage")).toMatchObject({
      currency: "EUR",
      balance: Math.round(before.balance * 80) / 100,
      costBasis: 94_400,
    });
  });

  it("converts a real asset's value, purchase price, loan and amount costs, not its percentage costs", async () => {
    await connect();
    const before = item("realAssets", "ra-home");
    await apply([convert("realAsset", "ra-home", "EUR")]);
    const after = item("realAssets", "ra-home");
    expect(after).toMatchObject({
      currency: "EUR",
      currentValue: 468_000,
      purchasePrice: 376_000,
      loan: { balance: 273_600, monthlyPayment: { value: 1984, basis: "nominal" } },
      behaviour: {
        insurance: { kind: "amountPerYear", amount: { value: 1680, basis: "real" } },
        maintenance: before.behaviour.maintenance,
        propertyTax: before.behaviour.propertyTax,
      },
    });
    expect(after.loan.interest).toEqual(before.loan.interest);
  });

  it("converts a debt's balance and payment", async () => {
    await connect();
    await apply([convert("debt", "debt-car", "GBP")]);
    // USD -> GBP at 1 / 1.5.
    expect(item("debts", "debt-car")).toMatchObject({
      currency: "GBP",
      balance: 8400,
      monthlyPayment: { value: 273.33 },
      interest: { apr: 0.064 },
    });
  });

  it("goes between two foreign currencies through the household currency, and back to it leaves currency unset", async () => {
    await connect();
    await apply([convert("debt", "debt-car", "EUR")]);
    expect(item("debts", "debt-car").balance).toBe(10_080);
    const p = await preview([convert("debt", "debt-car", "GBP")]);
    // EUR -> GBP = 1.25 / 1.5.
    expect(p.changes[0]).toContain("from EUR to GBP at 0.833333 GBP per EUR");
    expect(p.changes[0]).toContain("balance EUR 10,080 -> GBP 8,400");
    await apply([convert("debt", "debt-car", "USD")]);
    const back = item("debts", "debt-car");
    expect(back.balance).toBe(12_600);
    expect(back.monthlyPayment.value).toBe(410);
    expect("currency" in back).toBe(false);
  });

  it("refuses a missing rate, naming the pair and set_fx_rate, and stores nothing", async () => {
    await connect();
    const out = await preview([convert("account", "acc-cash", "JPY")]);
    expect(out.error.code).toBe("VALIDATION");
    expect(out.error.message).toBe(
      `operations[0] (convertCurrency account 'acc-cash'): no exchange rate from USD to JPY. Call set_fx_rate first for JPY and USD (e.g. {"from":"JPY","to":"USD","rate":...}), or pass "rate" (JPY per 1 USD).`,
    );
    const version = h.services.households.get("hh-sample").version;
    const applied = await call("apply_household_change", {
      householdId: "hh-sample",
      operations: [convert("account", "acc-cash", "JPY")],
      householdVersion: version,
    });
    expect(applied.error.code).toBe("VALIDATION");
    expect(h.services.households.get("hh-sample").version).toBe(version);
  });

  it("takes an explicit rate, and warns when the new currency has no rate for projections", async () => {
    await connect();
    const p = await preview([convert("account", "acc-cash", "JPY", { rate: 150 })]);
    expect(p.changes[0]).toContain("at 150 JPY per USD (rate given)");
    expect(p.warnings).toEqual([
      "No exchange rate between JPY and the household currency USD: projections fail until set_fx_rate adds one.",
    ]);
    // An explicit rate wins over the stored one.
    const q = await preview([convert("account", "acc-cash", "EUR", { rate: 0.9 })]);
    expect(q.changes[0]).toContain("at 0.9 EUR per USD (rate given)");
    expect(q.warnings).toBeUndefined();
  });

  it("is a no-op, described as such, for the currency the item already has", async () => {
    await connect();
    const before = item("accounts", "acc-cash");
    const out = await apply([convert("account", "acc-cash", "USD")]);
    expect(out.changes).toEqual([
      `Convert account "${before.name}" (acc-cash) to USD: already in USD, no change`,
    ]);
    expect(item("accounts", "acc-cash")).toEqual(before);
  });

  it("is all or nothing with the other operations in the call", async () => {
    await connect();
    const version = h.services.households.get("hh-sample").version;
    const out = await call("apply_household_change", {
      householdId: "hh-sample",
      operations: [
        convert("account", "acc-brokerage", "EUR"),
        { action: "update", kind: "account", id: "acc-nope", changes: { balance: 1 } },
      ],
      householdVersion: version,
    });
    expect(out.error.code).toBe("NOT_FOUND");
    expect(h.services.households.get("hh-sample").version).toBe(version);
    expect(item("accounts", "acc-brokerage").currency).toBeUndefined();
  });

  it("names plan settings held in the item's currency, which it does not convert", async () => {
    await connect();
    h.services.plans.patch(
      "plan-main",
      [
        {
          op: "add",
          path: "/realAssetSettings/ra-home",
          value: { hoa: { kind: "amountPerMonth", amount: { value: 250, basis: "real" } } },
        },
      ],
      undefined,
      actor,
    );
    const p = await preview([convert("realAsset", "ra-home", "EUR")]);
    expect(p.warnings).toHaveLength(1);
    expect(p.warnings[0]).toContain(
      'Plan settings for real asset "Home" (ra-home) are read in its currency, now EUR instead of USD',
    );
    expect(p.warnings[0]).toContain("(plan-main) realAssetSettings/ra-home/hoa/amount/value = 250");
    expect(p.warnings[0]).toContain("propose_change_set");
  });

  it("leaves the main plan's outcome where it was; relabelling the currency alone moves it", async () => {
    await connect(true);
    const ops = [
      convert("account", "acc-brokerage", "EUR"),
      convert("realAsset", "ra-home", "GBP"),
      convert("debt", "debt-car", "EUR"),
    ];
    const p = await preview(ops);
    const { before, after } = p.mainPlan;
    expect(after.endNetWorthReal).toBeGreaterThan(0);
    expect(Math.abs(after.endNetWorthReal - before.endNetWorthReal)).toBeLessThan(
      1e-6 * Math.abs(before.endNetWorthReal) + 1,
    );
    const relabel = await preview([
      { action: "update", kind: "account", id: "acc-brokerage", changes: { currency: "GBP" } },
    ]);
    expect(relabel.mainPlan.after.endNetWorthReal).toBeGreaterThan(
      relabel.mainPlan.before.endNetWorthReal * 1.01,
    );
  });
});

// ------------------------------------------------------------------------------------------ plain update
describe("an update that changes an item's currency", () => {
  it("warns about the amounts it leaves, in preview and apply, pointing at convertCurrency", async () => {
    await connect();
    const operations = [
      {
        action: "update",
        kind: "account",
        id: "acc-brokerage",
        changes: { currency: "EUR", balance: 100_000 },
      },
    ];
    const p = await preview(operations);
    const expected = `account "${item("accounts", "acc-brokerage").name}" (acc-brokerage): currency changed from USD to EUR, but these amounts were not changed and are now read as EUR: costBasis 118000. If they were in USD, use {"action":"convertCurrency","kind":"account","id":"acc-brokerage","to":"EUR"} instead, which converts every amount at the exchange rate; if they were already in EUR, ignore this.`;
    expect(p.warnings).toEqual([expected]);
    const out = await call("apply_household_change", {
      householdId: "hh-sample",
      operations,
      householdVersion: p.householdVersion,
    });
    expect(out.warnings).toEqual([expected]);
    expect(item("accounts", "acc-brokerage")).toMatchObject({
      currency: "EUR",
      costBasis: 118_000,
    });
  });

  it("names a real asset's loan and costs", async () => {
    await connect();
    const p = await preview([
      {
        action: "update",
        kind: "realAsset",
        id: "ra-home",
        changes: { currency: "EUR", currentValue: 468_000, loan: { balance: 273_600 } },
      },
    ]);
    expect(p.warnings).toHaveLength(1);
    expect(p.warnings[0]).toContain(
      "purchasePrice 470000; loan.monthlyPayment.value 2480; behaviour.insurance.amount.value 2100.",
    );
  });

  it("does not warn when the same operation sets every amount, or when the currency does not change", async () => {
    await connect();
    const p = await preview([
      {
        action: "update",
        kind: "account",
        id: "acc-brokerage",
        changes: { currency: "EUR", balance: 100_000, costBasis: 94_400 },
      },
      {
        action: "update",
        kind: "account",
        id: "acc-cash",
        changes: { currency: "EUR", balance: 1 },
      },
      { action: "update", kind: "debt", id: "debt-car", changes: { balance: 1 } },
    ]);
    expect(p.isError).toBeUndefined();
    expect(p.warnings).toBeUndefined();
  });

  it("REST: the same operation and warnings on POST /households/{id}/changes", async () => {
    await connect();
    const converted = await h.call<Json>("/api/v1/households/hh-sample/changes", {
      method: "POST",
      body: { operations: [convert("account", "acc-brokerage", "EUR")], dryRun: true },
    });
    expect(converted.status).toBe(200);
    expect(converted.json.changes[0]).toContain("costBasis USD 118,000 -> EUR 94,400");
    expect(converted.json.warnings).toEqual([]);
    const relabelled = await h.call<Json>("/api/v1/households/hh-sample/changes", {
      method: "POST",
      body: {
        operations: [
          { action: "update", kind: "account", id: "acc-brokerage", changes: { currency: "EUR" } },
        ],
        dryRun: true,
      },
    });
    expect(relabelled.json.warnings[0]).toContain("balance");
    expect(relabelled.json.warnings[0]).toContain("costBasis 118000");
  });
});
