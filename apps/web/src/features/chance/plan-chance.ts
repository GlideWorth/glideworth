/**
 * The chance of success a page shows for a plan. The dashboard, Plan in brief, the report and
 * Compare all read it from here, so a plan never shows a figure on one page and "not run" on another.
 *
 * The source is the run remembered for the plan as it is now (`useRememberedChance`: this browser's
 * last run on this plan version, restored from the tab's storage after a reload). Without one, the
 * last check-in's figure when it was taken on this version. This module does not decide when a run
 * goes out of date; `useRememberedChance` and the store do.
 */
import type { MonteCarloResult } from "@glideworth/core";
import { useLayoutEffect } from "react";
import { useChangesSinceCheckin } from "../checkins/checkins";
import { useRememberedChance } from "../demo/demo-chance";
import { useEditorStore } from "../plan-editor/state/doc-store";
import { readSavedChance } from "./chance-memory";
import { type ChanceRun, useMcStore } from "./mc-store";

export type PlanChance =
  | { sub: "run" | "example"; rate: number; trials: number; run: ChanceRun }
  | { sub: "checkin"; rate: number; trials: null; run?: undefined };

/** A stored run, when it was made on this version of the plan. */
export function runForVersion(
  run: ChanceRun | undefined,
  planVersion: number | undefined,
): ChanceRun | undefined {
  return run && planVersion !== undefined && run.planVersion === planVersion ? run : undefined;
}

/** The last check-in's chance of success, when it was taken on the plan as it is now. */
export function checkInChance(
  last: { planVersion: number; successRate: number | null } | null | undefined,
  planVersion: number | undefined,
): number | null {
  return last && planVersion !== undefined && last.planVersion === planVersion
    ? last.successRate
    : null;
}

/** What to show: the run for this version, else the check-in's figure for this version, else nothing. */
export function planChance(
  run: ChanceRun | undefined,
  checkedRate: number | null,
): PlanChance | null {
  if (run)
    return {
      sub: run.example ? "example" : "run",
      rate: run.result.successRate,
      trials: run.result.trials,
      run,
    };
  if (checkedRate !== null) return { sub: "checkin", rate: checkedRate, trials: null };
  return null;
}

/** The chance of success for `plan` as it is now (see the module comment). */
export function usePlanChance(
  plan: { id: string; version: number } | undefined,
): PlanChance | null {
  const run = useRememberedChance(plan);
  const lastCheckIn = useChangesSinceCheckin(plan?.id).data?.lastCheckIn;
  return planChance(run, run ? null : checkInChance(lastCheckIn, plan?.version));
}

/** A real (not example) run's result, for text that quotes the figure and its trials. */
export function realRunResult(chance: PlanChance | null): MonteCarloResult | null {
  return chance?.sub === "run" ? chance.run.result : null;
}

/**
 * Restore the runs remembered in this tab for several plans at once (Compare), the way
 * `useRememberedChance` does for one: a run saved for a plan's current version is put back in the
 * store, so every page reads it from the same place.
 */
export function useRememberedChances(plans: readonly { id: string; version: number }[]): void {
  const put = useMcStore((s) => s.put);
  const byPlan = useMcStore((s) => s.byPlan);
  const household = useEditorStore((s) => (s.ready ? s.householdId : null));
  const key = plans.map((p) => `${p.id}@${p.version}`).join(",");
  useLayoutEffect(() => {
    for (const p of plans) {
      if (runForVersion(byPlan[p.id], p.version)) continue;
      const saved = readSavedChance(p.id);
      if (!saved || saved.planVersion !== p.version) continue;
      put(p.id, {
        result: saved.result,
        planVersion: saved.planVersion,
        example: false,
        at: saved.at,
      });
    }
    // `key` stands for `plans`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, byPlan, put, household]);
}
