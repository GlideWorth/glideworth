/**
 * Latest chance-of-success result per plan, so the dashboard, insights and the report can show
 * it without re-running. A real run is also written to session storage (see chance-memory) so a
 * reload of this tab keeps it; example previews are memory only.
 */
import type { MonteCarloResult, MonteCarloSettings } from "@glideworth/core";
import { create } from "zustand";
import { rememberChanceRun } from "./chance-memory";

export interface ChanceRun {
  result: MonteCarloResult;
  planVersion: number;
  example: boolean;
  at: number;
  householdId?: string;
  settings?: MonteCarloSettings;
  temporary?: boolean;
  /**
   * Mark of the household and current finances the run read (chance-memory `householdMark`).
   * The plan version covers plan edits; this covers balances, people, exchange rates and the rest
   * of Current finances, which do not change the plan version.
   */
  householdMark?: string;
}

/** A run for the plan as it is now (`stale` when the household changed since it ran). */
export type ChanceView = ChanceRun & { stale: boolean };

/**
 * The run to show for a plan: none when it belongs to another plan version, marked `stale` when
 * Current finances changed since it ran (or the run predates the mark).
 */
export function chanceFor(
  run: ChanceRun | undefined,
  planVersion: number | undefined,
  householdMark: string | undefined,
  householdId?: string,
): ChanceView | undefined {
  if (!run || planVersion === undefined || run.planVersion !== planVersion) return undefined;
  if (householdId && run.householdId && householdId !== run.householdId) return undefined;
  return { ...run, stale: householdMark !== undefined && run.householdMark !== householdMark };
}

/** Where the demo's automatic run is. Absent means it has not reported yet. */
export type DemoChancePhase = "running" | "failed" | "unavailable";

interface McStore {
  byPlan: Record<string, ChanceRun>;
  demoPhase: Record<string, DemoChancePhase>;
  put: (planId: string, e: ChanceRun) => void;
  setDemoPhase: (planId: string, phase: DemoChancePhase | null) => void;
}

export const useMcStore = create<McStore>()((set) => ({
  byPlan: {},
  demoPhase: {},
  put: (planId, e) => {
    const temporary = !rememberChanceRun(planId, e);
    set((s) => ({ byPlan: { ...s.byPlan, [planId]: { ...e, temporary } } }));
  },
  setDemoPhase: (planId, phase) =>
    set((s) => {
      const demoPhase = { ...s.demoPhase };
      if (phase === null) delete demoPhase[planId];
      else demoPhase[planId] = phase;
      return { demoPhase };
    }),
}));

/** The sub-line of a chance-of-success figure worked out before the latest finances change. */
export function staleChanceLabel(updating: boolean): string {
  return updating ? "Updating for your latest changes…" : "Out of date: before your latest changes";
}
