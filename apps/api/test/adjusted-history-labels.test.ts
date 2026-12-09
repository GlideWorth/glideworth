import {
  buildPartnerSummary,
  buildSimulationInput,
  runMonteCarlo,
  simulate,
} from "@glideworth/core";
import { createSampleDocument, createUkSampleDocument } from "@glideworth/core/samples";
import { describe, expect, it } from "vitest";
import { buildPublicView } from "../src/services/shares.js";
import { compactMonteCarlo, mcHeadline } from "../src/views.js";

const LABEL =
  "Uses the ups and downs of US market history 1928-2025, adjusted so average returns match this plan's assumptions.";

function run(doc: ReturnType<typeof createSampleDocument>) {
  const plan = doc.plans[0]!;
  const input = buildSimulationInput(doc, plan.id, { trace: "off" });
  const mc = runMonteCarlo(input, { ...plan.monteCarlo, trials: 100, seed: 3 });
  return { input, mc, result: simulate(input) };
}

describe("the adjusted-history label goes with the chance of success", () => {
  const uk = run(createUkSampleDocument());
  const us = run(createSampleDocument());

  it("in the API / MCP Monte Carlo output (headline and field)", () => {
    expect(mcHeadline(uk.mc).endsWith(` ${LABEL}`)).toBe(true);
    const view = compactMonteCarlo(uk.mc) as { headline: string; returnsAdjustment?: unknown };
    expect(view.returnsAdjustment).toEqual(uk.mc.returnsAdjustment);
    expect(view.headline).toContain(LABEL);
    // A US plan replays history as recorded: no label.
    expect(mcHeadline(us.mc)).not.toContain("adjusted");
    expect(compactMonteCarlo(us.mc)).not.toHaveProperty("returnsAdjustment");
  });

  it("in a shared plan's snapshot", () => {
    const view = buildPublicView(uk.result, {
      planName: "UK plan",
      currency: "GBP",
      privacy: "full",
      basis: "real",
      label: null,
      successRate: uk.mc.successRate,
      trials: uk.mc.trials,
      successBasis: uk.mc.returnsAdjustment?.label ?? null,
      expiresAt: "2027-01-01T00:00:00.000Z",
    });
    expect(view.summary).toMatchObject({ successRate: uk.mc.successRate, successBasis: LABEL });
  });

  it("in the partner summary, next to (not inside) the confidence sentence", () => {
    const s = buildPartnerSummary({ input: uk.input, result: uk.result, monteCarlo: uk.mc });
    expect(s.confidence.basis).toBe(LABEL);
    expect(s.confidence.text).not.toContain("1928");
    const plain = buildPartnerSummary({ input: us.input, result: us.result, monteCarlo: us.mc });
    expect(plain.confidence).not.toHaveProperty("basis");
  });
});
