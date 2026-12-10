/**
 * Turning on "Use guardrails" used to store guardrails with no withdrawal-rate band, and every
 * analysis page (which runs the engine strict) then failed with an internal engine name.
 */
import { buildSimulationInput, Plan, simulate } from "@glideworth/core";
import { createSampleDocument, SAMPLE_PLAN_ID } from "@glideworth/core/samples";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NotAvailable, plainNotImplemented } from "../src/components/charts/states";
import {
  defaultGuardrails,
  editGuardrailSettings,
  withBand,
} from "../src/features/plan-editor/sections/guardrail-band";

const doc = createSampleDocument();
const plan = doc.plans.find((p) => p.id === SAMPLE_PLAN_ID)!;

describe("guardrails switch", () => {
  it("creates valid guardrails that the analysis pages (strict) can project before the band exists", () => {
    const g = defaultGuardrails(plan);
    const withG = Plan.parse({ ...plan, riskGuardrails: g });
    const input = buildSimulationInput({ ...doc, plans: [withG] }, withG.id, { strict: true });
    const r = simulate(input);
    expect(r.periods.length).toBeGreaterThan(0);
    expect(r.warnings.find((w) => w.refs.includes("riskGuardrails"))?.message).toMatch(
      /not been worked out/,
    );
  });

  it("stores the band only while the settings it was worked out for still apply", () => {
    const g = defaultGuardrails(plan);
    const on = { ...plan, riskGuardrails: g };
    const band = { cutAbove: 0.06, raiseBelow: 0.03 };
    expect(withBand(on, g, band).riskGuardrails?.withdrawalRateBand).toEqual(band);
    const changed = { ...on, riskGuardrails: { ...g, lowerGuardrail: 0.6 } };
    expect(withBand(changed, g, band)).toBe(changed);
    const off = { ...on, riskGuardrails: { ...g, enabled: false } };
    expect(withBand(off, g, band)).toBe(off);
  });

  it("a settings edit drops a band worked out for the old settings", () => {
    const g = {
      ...defaultGuardrails(plan),
      withdrawalRateBand: { cutAbove: 0.06, raiseBelow: 0.03 },
    };
    expect(editGuardrailSettings(g, { lowerGuardrail: 0.6 }).withdrawalRateBand).toBeUndefined();
    expect(editGuardrailSettings(g, { lowerGuardrail: 0.7 }).withdrawalRateBand).toBeDefined();
  });
});

describe("engine features not included yet", () => {
  it("are described in a plain sentence, never by the engine's internal name", () => {
    const err = Object.assign(new Error("x"), {
      name: "NotImplementedError",
      feature: "solvers.riskGuardrails",
      workstream: "d",
    });
    render(<NotAvailable what="This analysis" error={err} />);
    expect(screen.queryByText(/solvers\./)).toBeNull();
    expect(screen.getByText(/plan editor/)).toBeTruthy();
    for (const f of ["engine.historicalDeterministic", "tax.xx", "anything.else"])
      expect(plainNotImplemented(f)).not.toContain(f);
  });
});
