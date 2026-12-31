/**
 * The chance of success a page shows for a plan. The dashboard, Plan in brief, the report and
 * Compare all read it from here, so a plan never shows a figure on one page and "not run" on another.
 *
 * The source is the run remembered for the plan as it is now (`useRememberedChance`: this browser's
 * last run on this plan version, restored from the tab's storage after a reload). Without one, the
 * last check-in's figure when it was taken on this version. A figure worked out before the latest
 * change to Current finances is marked `stale` (`chanceFor` and the check-in comparison decide that),
 * and `updating` while its replacement is being worked out.
 */
import type { MonteCarloResult } from "@glideworth/core";
import { useLayoutEffect } from "react";
import { useChangesSinceCheckin } from "../checkins/checkins";
import { useRememberedChance } from "../demo/demo-chance";
import { useWorkspace } from "../../lib/workspace";
import { readSavedChance, useHouseholdMark } from "./chance-memory";
import { chanceFor, type ChanceRun, type ChanceView, useMcStore } from "./mc-store";

export type PlanChance = (
  | { sub: "run" | "example"; rate: number; trials: number; run: ChanceRun }
  | { sub: "checkin"; rate: number; trials: null; run?: undefined }
) & {
  /** Worked out before the latest change to Current finances. */
  stale: boolean;
  /** A replacement is being worked out now. */
  updating: boolean;
};

/** A stored run, when it was made on this version of the plan. */
export function runForVersion(
  run: ChanceRun | undefined,
  planVersion: number | undefined,
): ChanceRun | undefined {
  return run && planVersion !== undefined && run.planVersion === planVersion ? run : undefined;
}

/**
 * The last check-in's chance of success, when it was taken on the plan as it is now; `stale` when
 * Current finances changed since (`householdChanged` from the check-in comparison).
 */
export function checkInChance(
  last: { planVersion: number; successRate: number | null } | null | undefined,
  planVersion: number | undefined,
  householdChanged?: boolean | null,
): { rate: number; stale: boolean } | null {
  return last &&
    planVersion !== undefined &&
    last.planVersion === planVersion &&
    last.successRate !== null
    ? { rate: last.successRate, stale: householdChanged === true }
    : null;
}

/** What to show: the run for this version, else the check-in's figure for this version, else nothing. */
export function planChance(
  run: ChanceRun | ChanceView | undefined,
  checked: { rate: number; stale: boolean } | null,
  updating = false,
): PlanChance | null {
  if (run)
    return {
      sub: run.example ? "example" : "run",
      rate: run.result.successRate,
      trials: run.result.trials,
      run,
      stale: "stale" in run ? run.stale : false,
      updating,
    };
  if (checked)
    return {
      sub: "checkin",
      rate: checked.rate,
      trials: null,
      stale: checked.stale,
      updating: false,
    };
  return null;
}

/** The chance of success for `plan` as it is now (see the module comment). */
export function usePlanChance(
  plan: { id: string; version: number } | undefined,
): PlanChance | null {
  // What the pages simulate now: a run that read another household is marked stale.
  const doc = useWorkspace().data?.doc;
  const run = useRememberedChance(plan, doc);
  const since = useChangesSinceCheckin(plan?.id).data;
  const updating = useMcStore((s) => (plan ? s.demoPhase[plan.id] === "running" : false));
  return planChance(
    run,
    run ? null : checkInChance(since?.lastCheckIn, plan?.version, since?.householdChanged),
    updating,
  );
}

/** A real (not example) run's result, for text that quotes the figure and its trials. */
export function realRunResult(chance: PlanChance | null): MonteCarloResult | null {
  return chance?.sub === "run" && !chance.stale ? chance.run.result : null;
}

/**
 * Restore the runs remembered in this tab for several plans at once (Compare), the way
 * `useRememberedChance` does for one: a run saved for a plan's current version is put back in the
 * store, so every page reads it from the same place.
 */
export function useRememberedChances(plans: readonly { id: string; version: number }[]): void {
  const put = useMcStore((s) => s.put);
  const byPlan = useMcStore((s) => s.byPlan);
  const household = useWorkspace().data?.doc.household.id;
  const mark = useHouseholdMark();
  const key = plans.map((p) => `${p.id}@${p.version}`).join(",");
  useLayoutEffect(() => {
    if (!household || !mark) return;
    for (const p of plans) {
      if (chanceFor(byPlan[p.id], p.version, mark, household)) continue;
      const saved = readSavedChance(p.id, { id: household, mark });
      if (!saved || saved.planVersion !== p.version) continue;
      put(p.id, {
        householdId: household,
        ...(saved.settings ? { settings: saved.settings } : {}),
        result: saved.result,
        planVersion: saved.planVersion,
        example: false,
        at: saved.at,
        ...(saved.householdMark ? { householdMark: saved.householdMark } : {}),
      });
    }
    // `key` stands for `plans`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, byPlan, put, household, mark]);
}
