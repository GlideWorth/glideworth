/**
 * One definition per headline metric: simulate_plan series and explain_year (MCP and REST) report
 * spending, the withdrawal rate and the savings rate from the core functions the web app uses.
 */
import {
  loanPaymentsIn,
  retirementWithdrawalRate,
  spendingIn,
  withdrawalRateOf,
} from "@glideworth/core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp/server.js";
import { type Harness, setup, SIM_KEY } from "./helpers.js";

// oxlint-disable-next-line typescript/no-explicit-any -- tool payloads are untyped JSON that tests probe freely
type Json = any;
let h: Harness;
let client: Client | undefined;
afterEach(async () => {
  await client?.close().catch(() => {});
  client = undefined;
  h?.close();
});

async function call(name: string, args: Record<string, unknown>): Promise<Json> {
  if (!client) {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const server = createMcpServer({
      services: h.services,
      scopes: ["read", "simulate"],
      canWrite: false,
      actor: { kind: "mcp", label: "agent" },
    });
    await server.connect(b);
    client = new Client({ name: "agent", version: "0.0.0" });
    await client.connect(a);
  }
  const res = (await client.callTool({ name, arguments: args })) as { content: { text: string }[] };
  return JSON.parse(res.content[0]!.text);
}

describe("the API reads the core definitions", () => {
  it("simulate_plan series match spendingIn, withdrawalRateOf and the savings rate", async () => {
    h = setup({ realEngine: true });
    const { result } = h.services.sim.projection("plan-main", { trace: "off" });
    const out = await call("simulate_plan", {
      planId: "plan-main",
      series: ["spending", "withdrawalRate", "savingsRate"],
    });
    expect(out.years.length).toBe(result.periods.length);
    for (const [i, row] of (out.years as Json[]).entries()) {
      const p = result.periods[i]!;
      expect(row.year).toBe(p.year);
      expect(row.spending).toBe(Math.round(spendingIn(p, "real")));
      const wr = withdrawalRateOf(p.accounts);
      expect(row.withdrawalRate).toBe(wr === null ? null : Math.round(wr * 1e4) / 1e4);
      const sr = p.totals.savingsRate;
      expect(row.savingsRate).toBe(sr === null ? null : Math.round(sr * 1e4) / 1e4);
    }
  });

  it("explain_year (MCP and REST) gives the same spending, loan payments and rates", async () => {
    h = setup({ realEngine: true });
    const { result } = h.services.sim.projection("plan-main", { trace: "off" });
    const wr = retirementWithdrawalRate(result)!;
    const p = result.periods[wr.periodIndex]!;
    const mcp = await call("explain_year", { planId: "plan-main", year: p.year });
    const rest = (
      await h.call("/api/v1/plans/plan-main/insights/explain-year", {
        method: "POST",
        body: { year: p.year },
        key: SIM_KEY,
      })
    ).json;
    for (const y of [mcp, rest] as Json[]) {
      expect(y.spending).toBe(Math.round(spendingIn(p, "real")));
      expect(y.loanPayments).toBe(Math.round(loanPaymentsIn(p, "real")));
      expect(y.withdrawalRate).toBe(wr.rate);
      expect(y.savingsRate).toBe(p.totals.savingsRate);
      expect(y.sentences.join(" ")).toContain("of invested savings");
    }
  });
});
