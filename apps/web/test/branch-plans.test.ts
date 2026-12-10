/**
 * A branch plan (one made from another plan, e.g. a what-if saved as a branch) must project like any
 * other plan. The server stores it already resolved, with `lineage` recording its parent; the engine
 * refuses a plan that carries `lineage`, so the web app resolves the document first.
 */
import { buildSimulationInput, simulate } from "@glideworth/core";
import { createSampleDocument, SAMPLE_PLAN_ID } from "@glideworth/core/samples";
import { describe, expect, it } from "vitest";
import { withResolvedBranches } from "../src/lib/branch-plans";

function docWithBranch() {
  const doc = createSampleDocument();
  const main = doc.plans.find((p) => p.id === SAMPLE_PLAN_ID)!;
  const branch = {
    ...main,
    id: "branch-1",
    name: "Retire earlier",
    isMain: false,
    lineage: { parentPlanId: main.id, parentVersion: null, patch: [] },
  };
  return { doc: { ...doc, plans: [...doc.plans, branch] }, main, branch };
}

describe("projecting a branch plan", () => {
  it("fails on the raw document, which is what Results and the dashboard used to pass", () => {
    const { doc, branch } = docWithBranch();
    expect(() => buildSimulationInput(doc, branch.id)).toThrow(/materialised/);
  });

  it("projects once the document's branches are resolved, the same as its body projects alone", () => {
    const { doc, main, branch } = docWithBranch();
    const input = buildSimulationInput(withResolvedBranches(doc), branch.id, { trace: "off" });
    expect(input.plan.lineage).toBeUndefined();
    const viaBranch = simulate(input);
    const viaMain = simulate(buildSimulationInput(doc, main.id, { trace: "off" }));
    expect(viaBranch.summary).toEqual(viaMain.summary);
  });

  it("keeps the branch's own identity and leaves other plans and the original document alone", () => {
    const { doc, main, branch } = docWithBranch();
    const out = withResolvedBranches(doc);
    expect(out.plans.find((p) => p.id === branch.id)?.name).toBe("Retire earlier");
    expect(out.plans.find((p) => p.id === main.id)).toBe(main);
    expect(doc.plans.find((p) => p.id === branch.id)?.lineage).toBeDefined();
    const plain = createSampleDocument();
    expect(withResolvedBranches(plain)).toBe(plain);
  });
});
