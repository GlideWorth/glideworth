/**
 * Every kind of calculation, through MCP on the real engine: the tool that starts it and `get_job` must say the
 * same about the same job, in both levels of detail. And the result cache: a request that differs in anything
 * that shapes the answer is a new calculation; the same request is not.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUBMITTABLE, summarise } from "../src/jobs/kinds.js";
import { createMcpServer } from "../src/mcp/server.js";
import { type Harness, setup } from "./helpers.js";

// oxlint-disable-next-line typescript/no-explicit-any -- tool payloads are untyped JSON that tests probe freely
type Json = any;
const PLAN = "plan-main";
const ACTOR = { kind: "system", label: "test" } as const;
let h: Harness;
let c: Client;
let other: string;

beforeAll(async () => {
  h = setup({ realEngine: true, mcpAllowWrites: true });
  // Few trials, and guardrails for the tool that reads them from the plan.
  const plan = h.services.plans.get(PLAN);
  const guardrails = { enabled: true, start: { kind: "planStart" } };
  h.services.plans.patch(
    PLAN,
    [
      { op: "add", path: "/monteCarlo", value: { ...plan.monteCarlo, trials: 50 } },
      { op: "add", path: "/riskGuardrails", value: guardrails },
    ] as never,
    undefined,
    ACTOR,
  );
  other = h.services.plans.duplicate(PLAN, { name: "Other" }, ACTOR).id;
  // One edit to attribute.
  h.services.plans.patch(other, [{ op: "remove", path: "/flows/0" }] as never, undefined, ACTOR);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer({
    services: h.services,
    scopes: ["read", "simulate", "write"],
    canWrite: true,
  });
  c = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), c.connect(b)]);
});
afterAll(async () => {
  await c.close();
  h.close();
});

async function call(name: string, args: Record<string, unknown>): Promise<Json> {
  const r = (await c.callTool({ name, arguments: args }, undefined, { timeout: 110_000 })) as {
    content: { text: string }[];
    isError?: boolean;
  };
  expect(r.isError, r.content[0]!.text.slice(0, 300)).toBeFalsy();
  return JSON.parse(r.content[0]!.text);
}

const COMPARED: Record<string, { tool: string; args: Record<string, unknown> }> = {
  "monte-carlo": { tool: "run_monte_carlo", args: { trials: 100 } },
  historical: { tool: "run_historical_backtest", args: {} },
  "goal-seek": {
    tool: "solve",
    args: {
      kind: "goal-seek",
      variable: { kind: "spendingScale" },
      objective: { kind: "noShortfall" },
      direction: "maximize",
      bounds: { min: 0.5, max: 2 },
      maxEvaluations: 4,
    },
  },
  "max-spending": {
    tool: "solve",
    args: { kind: "max-spending", targetSuccessRate: 0.8, trials: 50, maxEvaluations: 4 },
  },
  guardrails: { tool: "guardrails", args: { method: "risk", trials: 50 } },
  sensitivity: { tool: "sensitivity", args: { metric: "successRate" } },
  attribution: { tool: "compare_plans", args: { attribute: true, metric: "successRate" } },
  "tax-strategy": { tool: "optimise_tax_strategy", args: {} },
  "strategy-matrix": { tool: "strategy_matrix", args: { successRate: false } },
  "roth-conversion-plan": { tool: "plan_roth_conversions", args: {} },
  "optimise-plan": {
    tool: "optimise_plan",
    args: { goal: "max-end-net-worth", levers: [{ kind: "toggle", flowId: "fl-401k" }] },
  },
};
/** Same `solve` tool and same summary as max-spending. */
const LIKE_MAX_SPENDING = [
  "earliest-retirement",
  "required-savings",
  "required-portfolio",
  "safe-withdrawal-rate",
];

describe("one summary per kind", () => {
  it("covers every kind a caller can start", () => {
    expect([...Object.keys(COMPARED), ...LIKE_MAX_SPENDING].sort()).toEqual(
      Object.keys(SUBMITTABLE).sort(),
    );
    for (const k of LIKE_MAX_SPENDING)
      expect(SUBMITTABLE[k as "required-savings"]).toMatchObject({
        summary: SUBMITTABLE["max-spending"].summary,
        widget: SUBMITTABLE["max-spending"].widget,
      });
  });

  it.each(Object.entries(COMPARED))(
    "%s: get_job says what the tool said",
    async (kind, { tool, args }) => {
      const target = tool === "compare_plans" ? { planIds: [PLAN, other] } : { planId: PLAN };
      const direct = await call(tool, { ...target, ...args, wait: 100 });
      expect(direct.status).toBe("succeeded");
      expect(h.services.jobs.get(direct.jobId).kind).toBe(kind);
      expect(await call("get_job", { jobId: direct.jobId })).toEqual(direct);

      const full = await call("get_job", { jobId: direct.jobId, detail: "full" });
      const stored = JSON.parse(
        JSON.stringify(summarise(kind, h.services.jobs.result(direct.jobId), "full")),
      );
      const { status: _status, ...rest } = stored;
      expect(full).toMatchObject(rest);
    },
    120_000,
  );

  it("says how to ask for the full result of a job that has not finished", async () => {
    const args = { planId: PLAN, trials: 101, detail: "full", wait: 0 };
    const pending = await call("run_monte_carlo", args);
    expect(pending.hint).toContain('detail "full"');
    const done = await call("get_job", { jobId: pending.jobId, detail: "full", wait: 60 });
    expect(await call("run_monte_carlo", { ...args, wait: 60 })).toMatchObject({
      percentiles: done.percentiles,
    });
  });

  it("passes on the result of a kind this build does not know", () => {
    expect(summarise("retired-kind", { a: 1 })).toEqual({ a: 1 });
    expect(summarise("toString", { a: 1 })).toEqual({ a: 1 });
  });
});

describe("cache identity", () => {
  /** The hash each start method submits, without running anything. */
  function identities(start: (sim: Harness["services"]["sim"]) => void): string {
    const { jobs } = h.services;
    const submit = jobs.submit.bind(jobs);
    let hash = "";
    jobs.submit = (a) => {
      hash = `${a.cache?.kind}:${a.cache?.hash}`;
      return {} as never;
    };
    try {
      start(h.services.sim);
    } finally {
      jobs.submit = submit;
    }
    return hash;
  }
  const candidate = { id: "a", label: "A", description: "", patch: [] };

  it("differs when anything that shapes the result differs", () => {
    const hashes = [
      identities((s) => s.startTaxStrategy(PLAN, {}, ACTOR)),
      identities((s) => s.startTaxStrategy(PLAN, { objective: "lifetimeTaxesReal" }, ACTOR)),
      identities((s) => s.startTaxStrategy(PLAN, { objective: "successRate" }, ACTOR)),
      identities((s) => s.startTaxStrategy(PLAN, { candidates: [candidate] }, ACTOR)),
      identities((s) => s.startStrategyMatrix(PLAN, {}, ACTOR)),
      identities((s) => s.startStrategyMatrix(PLAN, { successRate: false }, ACTOR)),
      identities((s) => s.startStrategyMatrix(PLAN, { candidates: [candidate] }, ACTOR)),
      identities((s) => s.startRothConversionPlan(PLAN, {} as never, ACTOR)),
      identities((s) => s.startRothConversionPlan(PLAN, { successRate: true } as never, ACTOR)),
    ];
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it("a default spelled out is the same request", () => {
    expect(identities((s) => s.startStrategyMatrix(PLAN, {}, ACTOR))).toBe(
      identities((s) => s.startStrategyMatrix(PLAN, { successRate: true }, ACTOR)),
    );
    expect(identities((s) => s.startTaxStrategy(PLAN, {}, ACTOR))).toBe(
      identities((s) => s.startTaxStrategy(PLAN, { objective: "endNetWorthReal" }, ACTOR)),
    );
  });
});
