import { expect, it } from "vitest";
import { simulate } from "../src/engine/simulate.js";
import { createSampleDocument, SAMPLE_PLAN_ID } from "../src/samples/index.js";
import { buildSimulationInput } from "../src/scenario.js";
import { migrateDocument, migratePlan } from "../src/schema/document.js";
import { HISTORICAL_SERIES, MARKET_DATASETS } from "../src/stochastic/data/index.js";

const price = { kind: "historical", series: "us-bonds", startYear: 2000 } as const;
it("uses coupon income separately from price growth in saved historical plans", () => {
  const doc = createSampleDocument();
  const plan = doc.plans.find((p) => p.id === SAMPLE_PLAN_ID)!;
  plan.assumptions.bondReturn = price;
  plan.assumptions.bondYield = price;
  const input = buildSimulationInput(migrateDocument({ ...doc, schemaVersion: 9 }), SAMPLE_PLAN_ID);
  input.finances.asOf = "2027-01";
  const { market } = simulate(input, { historical: HISTORICAL_SERIES }).periods[0]!;
  const ds = MARKET_DATASETS["us-1928"];
  const index = 2000 - ds.firstYear;
  expect(market.bonds).toBe(ds.series.bonds[index]);
  expect(market.bondYield).toBe(ds.series.bondYield[index]);
});
it("migrates the yield in saved plans and branch edits while retaining sequence options", () => {
  const plan = createSampleDocument().plans[0]!;
  const old = { ...price, modifier: 0.01, loopYear: 1980 };
  const next = { ...old, series: "us-bond-yield" };
  const path = "/assumptions/bondYield";
  const patch = [
    { op: "replace", path, value: old },
    { op: "replace", path: path + "/series", value: price.series },
  ];
  const migrated = migratePlan(
    {
      ...plan,
      assumptions: { ...plan.assumptions, bondYield: old },
      lineage: { parentPlanId: "parent", parentVersion: null, patch },
    },
    9,
  );
  expect(migrated.assumptions.bondYield).toEqual(next);
  expect(migrated.lineage?.patch.map((op) => ("value" in op ? op.value : null))).toEqual([
    next,
    next.series,
  ]);
});
