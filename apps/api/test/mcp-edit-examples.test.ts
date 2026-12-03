/**
 * The edit examples and format notes in the MCP tool schemas work as written, and a wrong date, a percentage
 * sent as a rate, or a wrong op shape comes back naming the field and the format it expects. An agent reads
 * only the schema and the errors, so both are checked here against the real engine. Synthetic sample only.
 */
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp/server.js";
import { type Harness, setup } from "./helpers.js";

// oxlint-disable-next-line typescript/no-explicit-any -- tool payloads are untyped JSON that tests probe freely
type Json = any;
let h: Harness;
let c: Client;
afterEach(async () => {
  await c?.close().catch(() => {});
  h?.close();
});

async function connect(): Promise<Client> {
  h = setup({ realEngine: true });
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
  return c;
}

type Result = { content: { text: string }[]; isError?: boolean };
async function call(name: string, args: Record<string, unknown>): Promise<Json> {
  const res = (await c.callTool({ name, arguments: args })) as Result;
  const text = res.content[0]!.text;
  // Arguments the input schema refuses come back as plain text from the SDK, not as our JSON error.
  if (res.isError && !text.startsWith("{")) return { isError: true, text };
  const body = JSON.parse(text);
  return res.isError ? { isError: true, ...body } : body;
}

/** Every description string in a tool's input schema, joined: what an MCP client shows the model. */
async function schemaText(tool: string): Promise<string> {
  const { tools } = await c.listTools();
  const t = tools.find((x) => x.name === tool);
  if (!t) throw new Error(`no tool ${tool}`);
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (k === "description" && typeof x === "string") out.push(x);
        else walk(x);
      }
  };
  walk(t.inputSchema);
  return out.join("\n");
}
/** The example as it is written in the schema (compact JSON), so the test fails if the text drifts. */
const shown = (text: string, example: unknown) => expect(text).toContain(JSON.stringify(example));

const CONVERT_CURRENCY = { action: "convertCurrency", kind: "account", id: "acc-cash", to: "EUR" };
const ONE_TIME_INCOME = {
  op: "add",
  path: "/income/-",
  value: {
    id: "inc-gift",
    name: "Gift",
    type: "windfall",
    owner: "joint",
    amount: { value: 10000, basis: "nominal" },
    frequency: "once",
    range: { start: { kind: "date", date: "2027-01" }, end: { kind: "never" } },
  },
};
const REPLACE_FIELD = {
  op: "replace",
  path: "/income/[id=inc-avery-salary]/amount/value",
  value: 95000,
};
const PLAN_GROWTH = {
  op: "add",
  path: "/accountSettings/acc-cash",
  value: { growth: { kind: "fixed", rate: 0.045 } },
};
const NEW_ACCOUNT = {
  name: "Easy-access savings",
  type: "savings",
  owner: "joint",
  balance: 20000,
  behaviour: { growth: { kind: "fixed", rate: 0.045 } },
};
const FIXED_GROWTH = { behaviour: { growth: { kind: "fixed", rate: 0.045 } } };

describe("plan op examples in the tool schemas", () => {
  it.each(["preview_changes", "propose_change_set", "create_branch"])(
    "%s shows the formats and the examples",
    async (tool) => {
      await connect();
      const text = await schemaText(tool);
      for (const ex of [ONE_TIME_INCOME, REPLACE_FIELD, PLAN_GROWTH]) shown(text, ex);
      expect(text).toContain('Months "YYYY-MM" (no day; a year = "2027-01")');
      expect(text).toContain("rates fractions (0.045 = 4.5%)");
      expect(text).toContain('basis "real" (today\'s money) or "nominal"');
    },
  );

  it("a one-time income in a given month is added as written", async () => {
    await connect();
    const out = await call("propose_change_set", {
      planId: "plan-main",
      ops: [ONE_TIME_INCOME],
      summary: "Gift in January 2027",
    });
    expect(out.isError).toBeUndefined();
    expect(out.changes).toEqual(["Added income: Gift US$10,000 (future money) in Jan 2027"]);
    const applied = await call("apply_change_set", { changeSetId: out.id });
    expect(applied.status).toBe("applied");
    const plan = h.services.plans.get("plan-main");
    expect(plan.income.find((i) => i.id === "inc-gift")).toMatchObject({
      frequency: "once",
      amount: { value: 10000, basis: "nominal" },
      range: { start: { kind: "date", date: "2027-01" } },
    });
  });

  it("one field on an existing item is replaced by id", async () => {
    await connect();
    const out = await call("preview_changes", { planId: "plan-main", ops: [REPLACE_FIELD] });
    expect(out.isError).toBeUndefined();
    expect(out.changes).toHaveLength(1);
    expect(out.changes[0]).toMatch(/95,000/);
  });

  it("a fixed growth rate for one account in this plan changes the outcome", async () => {
    await connect();
    const out = await call("preview_changes", { planId: "plan-main", ops: [PLAN_GROWTH] });
    expect(out.isError).toBeUndefined();
    expect(out.preview.after.endNetWorthReal).not.toBe(out.preview.before.endNetWorthReal);
  });
});

describe("the multi-plan example in the agent skill", () => {
  it("proposes to every active plan and applies as one, as written", async () => {
    await connect();
    const skill = readFileSync(
      new URL("../../../skills/glideworth/SKILL.md", import.meta.url),
      "utf8",
    );
    const section = skill.slice(skill.indexOf("**The same edit in several plans**"));
    const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(section)![1]!);
    expect(example.allPlans).toBe(true);
    const actor = { kind: "user" as const, label: "test" };
    h.services.plans.duplicate("plan-main", { name: "Copy" }, actor);
    const out = await call("propose_change_set", example);
    expect(out.isError).toBeUndefined();
    expect(out.changes).toEqual([
      "Added income: Deposit refund US$3,462 (future money) in Jan 2027",
    ]);
    const active = h.services.plans.list({ status: "active" }).map((p) => p.id);
    expect(active.length).toBeGreaterThan(2);
    expect(out.plans.map((p: Json) => p.planId).sort()).toEqual(active.sort());
    const applied = await call("apply_change_set", { groupId: out.groupId });
    expect(applied.status).toBe("applied");
    for (const id of active)
      expect(
        h.services.plans.get(id).income.find((i) => i.id === "inc-deposit-refund"),
      ).toMatchObject({
        frequency: "once",
        amount: { value: 3461.5, basis: "nominal" },
      });
  });
});

describe("household change examples in the tool schemas", () => {
  it.each(["preview_household_change", "apply_household_change"])(
    "%s shows the op shape and the examples",
    async (tool) => {
      await connect();
      const text = await schemaText(tool);
      shown(text, NEW_ACCOUNT);
      shown(text, FIXED_GROWTH);
      shown(text, { kind: "inherit" });
      shown(text, { interest: { apr: 0.049 } });
      shown(text, { archived: true });
      shown(text, [
        { action: "update", kind: "account", id: "acc-cash", changes: { balance: 30000 } },
      ]);
      shown(text, CONVERT_CURRENCY);
      expect(text).toContain("Rates are fractions (0.045 = 4.5%)");
      expect(text).toContain("Not RFC 6902");
    },
  );

  it("each example previews and applies as written", async () => {
    await connect();
    const operations = [
      { action: "add", kind: "account", item: NEW_ACCOUNT },
      { action: "update", kind: "account", id: "acc-cash", changes: FIXED_GROWTH },
      { action: "update", kind: "account", id: "acc-cash", changes: { balance: 30000 } },
      { action: "update", kind: "debt", id: "debt-car", changes: { interest: { apr: 0.049 } } },
      { action: "update", kind: "account", id: "acc-hsa", changes: { archived: true } },
    ];
    const preview = await call("preview_household_change", {
      householdId: "hh-sample",
      operations,
    });
    expect(preview.isError).toBeUndefined();
    expect(preview.changes).toHaveLength(5);
    // Fixed growth on a savings account moves the main plan's outcome.
    expect(preview.mainPlan.after.endNetWorthReal).not.toBe(
      preview.mainPlan.before.endNetWorthReal,
    );
    const applied = await call("apply_household_change", {
      householdId: "hh-sample",
      operations,
      householdVersion: preview.householdVersion,
    });
    expect(applied.applied).toBe(true);
    const { finances } = h.services.households.get("hh-sample");
    const cash = finances.accounts.find((a) => a.id === "acc-cash")!;
    expect(cash.behaviour.growth).toEqual({ kind: "fixed", rate: 0.045 });
    expect(cash.balance).toBe(30000);
    expect(finances.accounts.find((a) => a.name === "Easy-access savings")).toMatchObject({
      type: "savings",
      balance: 20000,
      behaviour: { growth: { kind: "fixed", rate: 0.045 } },
    });
    expect(finances.debts.find((d) => d.id === "debt-car")!.interest.apr).toBe(0.049);

    // {"kind":"inherit"} returns the account to the plan's rates.
    const back = await call("preview_household_change", {
      householdId: "hh-sample",
      operations: [
        {
          action: "update",
          kind: "account",
          id: "acc-cash",
          changes: { behaviour: { growth: { kind: "inherit" } } },
        },
      ],
    });
    expect(back.isError).toBeUndefined();
    expect(back.changes[0]).toMatch(/behaviour\.growth\.kind: fixed -> inherit/);
  });

  it("the convertCurrency example previews and applies as written once the rate is set", async () => {
    await connect();
    const missing = await call("preview_household_change", {
      householdId: "hh-sample",
      operations: [CONVERT_CURRENCY],
    });
    expect(missing.error.message).toContain("Call set_fx_rate first for EUR and USD");
    await call("set_fx_rate", { householdId: "hh-sample", from: "EUR", to: "USD", rate: 1.25 });
    const balance = h.services.households
      .get("hh-sample")
      .finances.accounts.find((a) => a.id === "acc-cash")!.balance;
    const preview = await call("preview_household_change", {
      householdId: "hh-sample",
      operations: [CONVERT_CURRENCY],
    });
    expect(preview.changes[0]).toContain("from USD to EUR at 0.8 EUR per USD");
    const applied = await call("apply_household_change", {
      householdId: "hh-sample",
      operations: [CONVERT_CURRENCY],
      householdVersion: preview.householdVersion,
    });
    expect(applied.applied).toBe(true);
    expect(
      h.services.households.get("hh-sample").finances.accounts.find((a) => a.id === "acc-cash"),
    ).toMatchObject({ currency: "EUR", balance: Math.round(balance * 80) / 100 });
  });
});

describe("validation errors name the field and the format it expects", () => {
  const income = (date: string) => ({
    ...ONE_TIME_INCOME,
    value: {
      ...ONE_TIME_INCOME.value,
      range: { start: { kind: "date", date }, end: { kind: "never" } },
    },
  });

  it.each(["2027-01-15", "Jan 2027"])("plan: a month written as %s", async (date) => {
    await connect();
    for (const tool of ["preview_changes", "propose_change_set"]) {
      const out = await call(tool, { planId: "plan-main", ops: [income(date)], summary: "x" });
      expect(out.error.code).toBe("VALIDATION");
      expect(out.error.message).toBe(
        'patched plan is invalid: /income/[id=inc-gift]/range/start/date: expected YYYY-MM, a month such as "2027-01" (no day)',
      );
    }
  });

  it("plan: a percentage where a rate is wanted", async () => {
    await connect();
    const out = await call("preview_changes", {
      planId: "plan-main",
      ops: [{ ...PLAN_GROWTH, value: { growth: { kind: "fixed", rate: 45 } } }],
    });
    expect(out.error.message).toBe(
      "patched plan is invalid: /accountSettings/acc-cash/growth/rate: a rate is a fraction per year: 0.045 means 4.5%; the maximum is 10",
    );
  });

  it("plan: an op with the wrong shape", async () => {
    await connect();
    const wrongOp = await call("propose_change_set", {
      planId: "plan-main",
      summary: "x",
      ops: [{ operation: "replace", path: REPLACE_FIELD.path, value: 1 }],
    });
    expect(wrongOp.error.code).toBe("VALIDATION");
    expect(wrongOp.error.message).toBe(
      'validation failed: ops.0.op: expected "op" to be add, remove, replace, move or test, e.g. {"op":"replace","path":"/expenses/[id=exp-living]/amount/value","value":5700}',
    );
    const noValue = await call("preview_changes", {
      planId: "plan-main",
      ops: [{ op: "replace", path: REPLACE_FIELD.path }],
    });
    expect(noValue.error.message).toBe("validation failed: ops.0.value: required");
  });

  it("household: a day where a month is wanted, and a percentage where a rate or share is", async () => {
    await connect();
    const update = (changes: object) =>
      call("preview_household_change", {
        householdId: "hh-sample",
        operations: [{ action: "update", kind: "account", id: "acc-cash", changes }],
      });
    expect((await update({ openedOn: "2027-01-15" })).error.message).toBe(
      `operations[0] (update account 'acc-cash'): validation failed: openedOn: expected YYYY-MM, a month such as "2027-01" (no day)`,
    );
    expect(
      (await update({ behaviour: { growth: { kind: "fixed", rate: 45 } } })).error.message,
    ).toBe(
      "operations[0] (update account 'acc-cash'): validation failed: behaviour.growth.rate: a rate is a fraction per year: 0.045 means 4.5%; the maximum is 10",
    );
    expect(
      (await update({ behaviour: { bondAllocation: { kind: "fixed", share: 30 } } })).error.message,
    ).toBe(
      "operations[0] (update account 'acc-cash'): validation failed: behaviour.bondAllocation.share: a share is a fraction from 0 to 1: 0.3 means 30%",
    );
  });

  it("household: RFC 6902 ops sent where household operations are wanted", async () => {
    await connect();
    const out = await call("preview_household_change", {
      householdId: "hh-sample",
      operations: [{ op: "add", path: "/accounts/-", value: NEW_ACCOUNT }],
    });
    expect(out.isError).toBe(true);
    expect(out.text).toContain(
      'expected "action" to be add, update, remove, convertCurrency or updateHousehold, e.g. {"action":"update","kind":"account","id":"acc-cash","changes":{"balance":30000}} at operations[0].action',
    );
  });

  it("REST: the same messages for a plan change set and a household change", async () => {
    await connect();
    const plan = await h.call<Json>("/api/v1/plans/plan-main/change-sets", {
      method: "POST",
      body: { ops: [income("2027-01-15")], summary: "x" },
    });
    expect(plan.status).toBe(400);
    expect(plan.json.error.message).toBe(
      'patched plan is invalid: /income/[id=inc-gift]/range/start/date: expected YYYY-MM, a month such as "2027-01" (no day)',
    );
    const household = await h.call<Json>("/api/v1/households/hh-sample/changes", {
      method: "POST",
      body: { operations: [{ op: "add", path: "/accounts/-", value: NEW_ACCOUNT }], dryRun: true },
    });
    expect(household.status).toBe(400);
    expect(JSON.stringify(household.json)).toContain('expected \\"action\\" to be add, update');
  });
});
