/**
 * In the demo, chance of success runs by itself: a visitor should see the headline number
 * without first finding the chance-of-success page, and that page should show the same run.
 * Real workspaces run it on demand, and both re-run a run that Current finances made out of date.
 *
 * The run lives with the app shell, not the dashboard, so leaving the dashboard does not cancel
 * it. The result is also kept in session storage so a full page load of /demo/chance (a new
 * JavaScript context) still shows the run the dashboard just finished.
 */
import type { Plan, SimulationInput } from "@glideworth/core";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { DEMO_KEYS, isDemo } from "../../lib/demo";
import {
  inputMark,
  parseSavedChance,
  readSavedChance,
  type SavedChance,
} from "../chance/chance-memory";
import { McCancelled, runChanceOfSuccess } from "../chance/mc-pool";
import { type ChanceView, chanceFor, useMcStore } from "../chance/mc-store";
import { useEditorStore } from "../plan-editor/state/doc-store";

export type { SavedChance };

export function readDemoChance(): SavedChance | null {
  if (!isDemo()) return null;
  try {
    return parseSavedChance(sessionStorage.getItem(DEMO_KEYS.chance));
  } catch {
    return null;
  }
}

export function writeDemoChance(saved: SavedChance): void {
  try {
    sessionStorage.setItem(DEMO_KEYS.chance, JSON.stringify(saved));
  } catch {
    // Full or blocked: this page still has the result in memory.
  }
}

let autoAbort: AbortController | null = null;
/** Identifies the automatic run whose "running" phase is on screen, so a finished older run cannot clear a newer one. */
let phaseToken: object | null = null;

/** Stop the demo's automatic run so a manual "Run" on the chance page is the one that lands. */
export function cancelDemoChanceRun(): void {
  autoAbort?.abort();
  autoAbort = null;
}

/**
 * The run already in memory for this plan version, or the one saved in this tab. Reading session
 * storage before paint is what lets /chance (and the dashboard) open onto the last run instead of
 * "No run yet" after a reload. A different plan version is a different plan, so it is not restored.
 * A run worked out before the latest change to Current finances comes back marked `stale`.
 */
export function useRememberedChance(
  plan: { id: string; version: number } | undefined,
  /** What the pages simulate now; a run that read another household is marked `stale`. */
  input?: { household: { id: string }; finances: unknown },
): ChanceView | undefined {
  const put = useMcStore((s) => s.put);
  const stored = useMcStore((s) => (plan ? s.byPlan[plan.id] : undefined));
  const household = input?.household;
  const finances = input?.finances;
  const mark = useMemo(
    () => (household && finances ? inputMark({ household, finances }) : undefined),
    [household, finances],
  );
  const householdId = household?.id;
  const planId = plan?.id;
  const planVersion = plan?.version;
  const editorHousehold = useEditorStore((s) => (s.ready ? s.householdId : null));
  useLayoutEffect(() => {
    if (planId === undefined || planVersion === undefined) return;
    if (chanceFor(stored, planVersion, mark, householdId)) return;
    const saved = isDemo()
      ? readDemoChance()
      : readSavedChance(planId, householdId && mark ? { id: householdId, mark } : undefined);
    if (!saved || saved.planId !== planId || saved.planVersion !== planVersion) return;
    put(planId, {
      ...(householdId ? { householdId } : {}),
      ...(saved.settings ? { settings: saved.settings } : {}),
      result: saved.result,
      planVersion: saved.planVersion,
      example: false,
      at: saved.at,
      ...(saved.householdMark ? { householdMark: saved.householdMark } : {}),
    });
  }, [planId, planVersion, stored, put, editorHousehold, householdId, mark]);
  return chanceFor(stored, planVersion, mark, householdId);
}

/** Wait this long after the last change before re-running, so typing in a sheet runs it once. */
const REFRESH_DELAY_MS = 600;

/**
 * Keeps the active plan's chance of success current. In the demo it runs by itself when there is
 * no run yet. Everywhere, a run that went out of date (Current finances changed since it ran) is
 * re-run in the background with the same trials and seed, and shows as out of date meanwhile.
 */
export function useAutoChanceOfSuccess(input: SimulationInput | undefined, plan: Plan | undefined) {
  const put = useMcStore((s) => s.put);
  const setDemoPhase = useMcStore((s) => s.setDemoPhase);
  useEffect(() => {
    if (!plan || !input) return;
    const demo = isDemo();
    const mark = inputMark(input);
    const live = chanceFor(
      useMcStore.getState().byPlan[plan.id],
      plan.version,
      mark,
      input.household.id,
    );
    if (live && !live.stale) return;
    if (live?.example) return;
    if (!live) {
      if (!demo) return;
      const saved = readDemoChance();
      if (
        saved &&
        saved.planId === plan.id &&
        saved.planVersion === plan.version &&
        saved.householdMark === mark
      ) {
        put(plan.id, {
          ...(saved.settings ? { settings: saved.settings } : {}),
          householdId: input.household.id,
          result: saved.result,
          planVersion: saved.planVersion,
          example: false,
          at: saved.at,
          householdMark: mark,
        });
        return;
      }
    }
    if (typeof Worker === "undefined") {
      if (demo && !live) setDemoPhase(plan.id, "unavailable");
      return;
    }
    const settings = live
      ? {
          ...(live.settings ?? plan.monteCarlo),
          trials: live.result.trials,
          seed: live.result.seed,
        }
      : plan.monteCarlo;
    const ac = new AbortController();
    const token = {};
    const planId = plan.id;
    const planVersion = plan.version;
    // "Updating" shows at once; the run itself waits for edits to settle.
    phaseToken = token;
    setDemoPhase(planId, "running");
    const timer = setTimeout(
      () => {
        autoAbort = ac;
        runChanceOfSuccess(input, settings, { signal: ac.signal })
          .then((result) => {
            if (ac.signal.aborted) return;
            const at = Date.now();
            put(planId, {
              result,
              planVersion,
              example: false,
              at,
              householdMark: mark,
              householdId: input.household.id,
              settings,
            });
          })
          .catch((e: unknown) => {
            if (e instanceof McCancelled || ac.signal.aborted) return;
            console.warn("Chance of success failed", e);
            if (phaseToken === token) setDemoPhase(planId, "failed");
          })
          .finally(() => {
            if (autoAbort === ac) autoAbort = null;
            if (phaseToken === token && useMcStore.getState().demoPhase[planId] === "running") {
              setDemoPhase(planId, null);
            }
          });
      },
      live ? REFRESH_DELAY_MS : 0,
    );
    return () => {
      clearTimeout(timer);
      ac.abort();
      if (autoAbort === ac) autoAbort = null;
      if (phaseToken === token) {
        phaseToken = null;
        setDemoPhase(planId, null);
      }
    };
  }, [input, plan, put, setDemoPhase]);
}
