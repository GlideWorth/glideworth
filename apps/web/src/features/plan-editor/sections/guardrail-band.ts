/**
 * Risk-based guardrails need a withdrawal-rate band before the engine can apply them year by
 * year. The band comes from `evaluateGuardrails` (a Monte Carlo search), so the plan editor works
 * it out in the background when guardrails are switched on or their settings change, and stores
 * it on the plan.
 */
import {
  type Plan,
  type RiskGuardrails,
  type SimulationInput,
  SimulationOptions,
} from "@glideworth/core";
import { runChanceOfSuccess } from "../../chance/mc-pool";
import { bridge } from "../../results/core-bridge";
import { editPlan, useEditorStore } from "../state/doc-store";

export type GuardrailBand = NonNullable<RiskGuardrails["withdrawalRateBand"]>;

/** Guardrails as the switch creates them: the "Balanced 70–95%" preset from retirement. */
export function defaultGuardrails(plan: Plan): RiskGuardrails {
  const retire = plan.milestones.find((m) => m.kind === "retirement");
  return {
    enabled: true,
    start: retire
      ? { kind: "milestone", milestoneId: retire.id, offsetMonths: 0 }
      : { kind: "planStart", offsetMonths: 0 },
    targetSuccess: 0.8,
    lowerGuardrail: 0.7,
    upperGuardrail: 0.95,
    adjustmentStep: 0.1,
    scope: "discretionary",
  };
}

/** The settings the band depends on (everything except `enabled` and the band itself). */
function settingsKey(g: RiskGuardrails): string {
  const { enabled: _e, withdrawalRateBand: _b, ...rest } = g;
  return JSON.stringify(rest);
}

/** Settings edit: the old band no longer matches, so drop it until it is worked out again. */
export function editGuardrailSettings(
  g: RiskGuardrails,
  v: Partial<RiskGuardrails>,
): RiskGuardrails {
  const next: RiskGuardrails = { ...g, ...v };
  if (settingsKey(next) === settingsKey(g)) return next;
  const { withdrawalRateBand: _b, ...rest } = next;
  return rest;
}

/** Can a band be worked out for these settings? */
export function guardrailsValid(g: RiskGuardrails): boolean {
  return g.lowerGuardrail < g.upperGuardrail;
}

/**
 * Store `band` on the plan, but only if guardrails are still on with the settings it was worked
 * out for (the user may have changed them while it ran).
 */
export function withBand(plan: Plan, forSettings: RiskGuardrails, band: GuardrailBand): Plan {
  const cur = plan.riskGuardrails;
  if (!cur?.enabled || settingsKey(cur) !== settingsKey(forSettings)) return plan;
  return { ...plan, riskGuardrails: { ...cur, withdrawalRateBand: band } };
}

let seq = 0;

/**
 * Work out the band for plan `planId` with guardrails `g` and store it. Resolves to an error
 * sentence when it cannot be worked out, `null` when stored (or overtaken by a newer request).
 */
export async function workOutGuardrailBand(
  planId: string,
  g: RiskGuardrails,
): Promise<string | null> {
  const id = ++seq;
  const doc = useEditorStore.getState().draft;
  const plan = doc?.plans.find((p) => p.id === planId);
  if (!doc || !plan) return null;
  const input: SimulationInput = {
    household: doc.household,
    finances: doc.finances,
    plan: { ...plan, lineage: undefined, riskGuardrails: g },
    options: SimulationOptions.parse({ strict: false, trace: "off" }),
  };
  try {
    const r = await bridge.evaluateGuardrails(input, g, {
      evaluate: (inp: SimulationInput) =>
        runChanceOfSuccess(inp, {
          ...inp.plan.monteCarlo,
          trials: 300,
          seed: inp.plan.monteCarlo.seed ?? 20260101,
        }),
    });
    if (id !== seq) return null;
    if (!r.withdrawalRateBand)
      return "The guardrails could not be worked out for this plan. Check that it has investments to draw from.";
    const band = r.withdrawalRateBand;
    editPlan(planId, (p) => withBand(p, g, band), "Work out guardrails");
    return null;
  } catch {
    if (id !== seq) return null;
    return "The guardrails could not be worked out for this plan. Check that it has investments to draw from and spending to adjust.";
  }
}
