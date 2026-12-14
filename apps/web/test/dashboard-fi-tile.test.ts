/**
 * The dashboard's Financial independence tile (bug hunt 2026-12-10, finding 13): a fully funded plan
 * whose pot never reaches 25× spending said "Never reaches 25× spending" beside "Fully funded". The
 * tile now shows when work becomes optional, and "not reached" only with its reason.
 */
import { applyPlanPatch, buildSimulationInput, type Plan, simulate } from "@glideworth/core";
import { createSampleDocument, SAMPLE_PLAN_ID } from "@glideworth/core/samples";
import { describe, expect, it } from "vitest";
import { compareMetrics } from "../src/features/compare/compare-model";
import { fiMetrics, fiTargetLabel, fiTileText } from "../src/features/dashboard/dashboard-view";

const doc = createSampleDocument();
const input = buildSimulationInput(doc, SAMPLE_PLAN_ID);
const people = doc.household.people;

function tile(plan: Plan) {
  const r = simulate({ ...input, plan });
  const fi = fiMetrics(r, plan, people);
  return { r, fi, text: fiTileText(fi.fi, fi.yearsToFi, fiTargetLabel(plan)) };
}

describe("Financial independence tile", () => {
  it("a fully funded sample never shows 'Never reaches': work is optional from retirement", () => {
    const { r, fi, text } = tile(input.plan);
    expect(r.summary.success).toBe(true);
    expect(r.milestones.find((m) => m.milestoneId === "ms-fi")?.status).toBe("never");
    expect(text).toEqual({
      value: "2041",
      status: "in 15 years · when work becomes optional",
      meaning: "When work becomes optional",
    });
    expect(JSON.stringify(text)).not.toMatch(/never/i);
    expect(fi.fiMonth).toBe("2041-03");
    expect(compareMetrics(r, input.plan, people).fiYear).toBe(2041);
  });

  it("names the target when savings reach it first", () => {
    const plan = applyPlanPatch(input.plan, [
      { op: "replace", path: "/milestones/[id=ms-fi]/criteria/0/threshold/multiple", value: 12 },
    ]);
    const { text } = tile(plan);
    expect(text.status).toMatch(/^in \d+ years · savings reach 12× spending$/);
  });

  it("says why when the money runs short", () => {
    const plan: Plan = {
      ...input.plan,
      expenses: input.plan.expenses.map((e) =>
        "value" in e.amount ? { ...e, amount: { ...e.amount, value: e.amount.value * 3 } } : e,
      ),
    };
    const { r, text } = tile(plan);
    expect(r.summary.success).toBe(false);
    expect(text).toEqual({
      value: "Not reached",
      status: `Money runs short in ${r.summary.firstShortfallYear}`,
      meaning: "When work becomes optional",
    });
  });
});
