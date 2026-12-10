/**
 * Numbers in the sentences the REST API and MCP tools write: trial counts are grouped ("1,000"),
 * and ages set in a plan read "59 and 6 months", not "59.5". Synthetic sample household.
 */
import { buildSimulationInput, runMonteCarlo } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { describe, expect, it } from "vitest";
import { describeDate, mcHeadline } from "../src/views.js";

describe("numbers in API and MCP sentences", () => {
  it("groups the trial counts in the chance-of-success headline", () => {
    const doc = createSampleDocument();
    const plan = doc.plans[0]!;
    const input = buildSimulationInput(doc, plan.id, { trace: "off" });
    const mc = runMonteCarlo(input, { ...plan.monteCarlo, trials: 100, seed: 3 });
    const text = mcHeadline({ ...mc, trials: 12_000 });
    expect(text).toMatch(/12,000 trials/);
    expect(text).not.toMatch(/12000/);
  });

  it("writes an age set in a plan with its months in words", () => {
    expect(describeDate({ kind: "age", personId: "p-avery", age: 59.5 })).toBe(
      "p-avery age 59 and 6 months",
    );
    expect(describeDate({ kind: "age", personId: "p-avery", age: 62 })).toBe("p-avery age 62");
  });
});
