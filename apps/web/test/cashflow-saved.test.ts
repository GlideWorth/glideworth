/**
 * docs/launch/qa-planner.md bug 14: the cash-flow tiles and the diagram use one meaning of "saved".
 * The Saved tile is the diagram's "Saved"; the Savings rate tile starts from that figure and takes off
 * withdrawals and one-off money, which must give the engine's own savings-rate numerator.
 */
import { buildSimulationInput, simulate, type GlideworthDocument } from "@glideworth/core";
import { createSampleDocument, createUkSampleDocument } from "@glideworth/core/samples";
import { importProjectionLab } from "@glideworth/importers";
import { describe, expect, it } from "vitest";
import { buildSyntheticExport } from "../../../packages/importers/test/fixtures/projectionlab-synthetic";
import { buildSankey, savingsRateSub } from "../src/features/cashflow/sankey";
import { buildEntityIndex } from "../src/features/results/model";

const imported = (): GlideworthDocument =>
  importProjectionLab(buildSyntheticExport() as never).document;

const households: [string, () => GlideworthDocument][] = [
  ["ProjectionLab import (pay into an account, a final-salary pension)", imported],
  ["US sample", createSampleDocument],
  ["UK sample", createUkSampleDocument],
];

describe("cash flow: one meaning of saved", () => {
  for (const [name, make] of households)
    it(`Saved less withdrawals and one-off money is the savings-rate numerator: ${name}`, () => {
      const doc = make();
      const plan = doc.plans[0]!;
      const result = simulate(buildSimulationInput(doc, plan.id));
      const index = buildEntityIndex(doc, plan);
      for (let i = 0; i < result.periods.length; i++) {
        const p = result.periods[i]!;
        const t = buildSankey(result, i, i, "nominal", "grouped", index).totals;
        const afterTax = p.totals.afterTaxIncome!;
        const net = t.saved - t.withdrawn - (p.totals.oneOffInflows ?? 0);
        const expected = afterTax > 0 ? Math.min(afterTax, Math.max(0, net)) : 0;
        expect(p.totals.savedFromIncome!, `${p.year}`).toBeCloseTo(expected, 2);
      }
    });

  it("the imported household pays into a final-salary scheme, so the check above covers it", () => {
    const doc = imported();
    const result = simulate(buildSimulationInput(doc, doc.plans[0]!.id));
    const scheme = result.periods.flatMap((p) =>
      p.ledger.filter((e) => e.kind === "contribution" && e.to.startsWith("external:db:")),
    );
    expect(scheme.length).toBeGreaterThan(0);
  });

  it("writes the savings-rate line from the Saved tile's figure", () => {
    const money = (v: number) => `£${Math.round(v).toLocaleString("en-GB")}`;
    // The imported household's first year: £5,670 saved, £14,317 withdrawn, nothing kept.
    expect(
      savingsRateSub(
        { saved: 5670, withdrawn: 14_317 },
        { saved: 0, afterTax: 7023, oneOff: 0 },
        money,
      ),
    ).toBe("£5,670 saved, less £14,317 withdrawn: £0 kept of £7,023 after-tax income");
    expect(
      savingsRateSub(
        { saved: 9000, withdrawn: 0 },
        { saved: 9000, afterTax: 40_000, oneOff: 0 },
        money,
      ),
    ).toBe("£9,000 saved of £40,000 after-tax income");
  });
});

describe("cash receipts exclude missing funding", () => {
  it("keeps the loan payoff on the diagram but counts only the net sale deposit as receipts", () => {
    const doc = createSampleDocument();
    const plan = doc.plans[0]!;
    const result = simulate(buildSimulationInput(doc, plan.id));
    const p = result.periods[0]!;
    p.ledgerNodes = (["asset", "account", "debt"] as const).map((kind) => ({
      id: kind,
      kind,
      label: kind,
    }));
    p.ledger = [
      { from: "asset", to: "debt", kind: "debt-payment", amount: 40000 },
      { from: "asset", to: "account", kind: "sale", amount: 60000 },
    ];
    const graph = buildSankey(result, 0, 0, "nominal", "grouped", buildEntityIndex(doc, plan));
    expect(graph.links).toHaveLength(2);
    expect(graph.totals).toMatchObject({
      sales: 60000,
      inflow: 60000,
      saved: 60000,
      debt: 0,
      income: 0,
    });
  });

  it.each([
    [50206, 0, 0, 11069],
    [0, 0, 0, 61275],
    [30000, 10000, 21275, 0],
  ])("income %i, withdrawals %i, sale %i, gap %i", (income, withdrawn, sales, shortfall) => {
    const doc = createSampleDocument();
    const plan = doc.plans[0]!;
    const result = simulate(buildSimulationInput(doc, plan.id));
    const p = result.periods[0]!;
    p.ledgerNodes = (["income", "account", "asset", "shortfall", "pool", "expense"] as const).map(
      (kind) => ({ id: kind, kind, label: kind }),
    );
    p.ledger = [
      { from: "income", to: "pool", kind: "income", amount: income },
      { from: "account", to: "pool", kind: "withdrawal", amount: withdrawn },
      { from: "asset", to: "pool", kind: "sale", amount: sales },
      { from: "shortfall", to: "pool", kind: "shortfall", amount: shortfall },
      { from: "pool", to: "expense", kind: "expense", amount: 61275 },
    ];
    for (const grouping of ["grouped", "detail"] as const) {
      const graph = buildSankey(result, 0, 0, "nominal", grouping, buildEntityIndex(doc, plan));
      expect(graph.totals.inflow).toBe(61275 - shortfall);
      expect(graph.totals).toMatchObject({ income, withdrawn, sales, shortfall });
      expect(graph.links.filter((l) => l.target === "pool").reduce((s, l) => s + l.value, 0)).toBe(
        61275,
      );
    }
  });
});
