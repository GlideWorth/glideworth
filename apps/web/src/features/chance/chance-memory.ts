/**
 * The last real chance-of-success run, kept in session storage so a reload of this tab still
 * shows it on the dashboard and on /chance. Example previews are not stored. A new tab starts empty.
 *
 * A run belongs to one household as it was when the run finished. The key carries the household id,
 * so another account in this tab never reads it, and the saved run carries a mark of the household's
 * contents (people, accounts, balances), so a reload after a balance update does not bring back a
 * figure computed from the old balances. The plan version covers edits to the plan itself.
 */
import type { MonteCarloResult } from "@glideworth/core";
import { useMemo } from "react";
import { DEMO_KEYS, isDemo } from "../../lib/demo";
import { householdMark } from "../../lib/household-mark";
import { useWorkspace } from "../../lib/workspace";
import { useEditorStore } from "../plan-editor/state/doc-store";
import type { ChanceRun } from "./mc-store";

export { householdMark };

export interface SavedChance {
  planId: string;
  planVersion: number;
  result: MonteCarloResult;
  at: number;
  settings?: ChanceRun["settings"];
  /** Mark of the household's contents the run read (absent in runs saved before it existed). */
  householdMark?: string;
}

export function workspaceChanceKey(householdId: string, planId: string): string {
  return `glideworth:chance:v2:${householdId}:${planId}`;
}

/** Mark of what a run of `input` reads from the household (see `householdMark`). */
export function inputMark(input: { household: object; finances: unknown }): string {
  return householdMark(input.household, input.finances);
}

/**
 * Mark of the household as the analysis pages see it now. A chance run with another mark was
 * worked out before the latest change to Current finances.
 */
export function useHouseholdMark(): string | undefined {
  const { data } = useWorkspace();
  const household = data?.doc.household;
  const finances = data?.doc.finances;
  return useMemo(
    () => (household && finances ? householdMark(household, finances) : undefined),
    [household, finances],
  );
}

/** The household open in the editor: its id for the key and the mark of its current contents. */
function currentHousehold(): { id: string; mark: string } | null {
  const doc = useEditorStore.getState().draft;
  if (!doc) return null;
  return { id: doc.household.id, mark: householdMark(doc.household, doc.finances) };
}

export function parseSavedChance(raw: string | null): SavedChance | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as SavedChance;
    if (!v || typeof v.planId !== "string" || typeof v.planVersion !== "number" || !v.result)
      return null;
    if (typeof v.result.successRate !== "number" || typeof v.result.trials !== "number")
      return null;
    return v;
  } catch {
    return null;
  }
}

function writeBlob(key: string, saved: SavedChance): boolean {
  try {
    sessionStorage.setItem(key, JSON.stringify(saved));
    return true;
  } catch {
    // A full result (every trial) can exceed the quota. The headline figures are enough to restore.
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({ ...saved, result: { ...saved.result, trialSummaries: [] } }),
      );
      return true;
    } catch {
      // Don't let a previous run with different settings reappear on reload.
      try {
        sessionStorage.removeItem(key);
      } catch {
        /* Storage is blocked. */
      }
      return false;
    }
  }
}

/** Read the run saved for this plan, if the household is still as it was. In the demo there is one shared slot. */
export function readSavedChance(
  planId: string,
  scope?: { id: string; mark: string },
): SavedChance | null {
  try {
    if (isDemo()) {
      const saved = parseSavedChance(sessionStorage.getItem(DEMO_KEYS.chance));
      return saved && saved.planId === planId ? saved : null;
    }
    const hh = scope ?? currentHousehold();
    if (!hh) return null;
    const saved = parseSavedChance(sessionStorage.getItem(workspaceChanceKey(hh.id, planId)));
    if (!saved || saved.planId !== planId || saved.householdMark !== hh.mark) return null;
    return saved;
  } catch {
    return null;
  }
}

/** Persist a finished run. Example previews stay in memory only. */
export function rememberChanceRun(planId: string, run: ChanceRun): boolean {
  if (run.example) return false;
  const saved = {
    planId,
    planVersion: run.planVersion,
    result: run.result,
    at: run.at,
    settings: run.settings,
    ...(run.householdMark ? { householdMark: run.householdMark } : {}),
  };
  if (isDemo()) return writeBlob(DEMO_KEYS.chance, saved);
  // An analysis route can open without the editor ever loading. Use the original
  // simulation input even if the user changed workspaces while workers ran.
  const hh =
    run.householdId && run.householdMark
      ? { id: run.householdId, mark: run.householdMark }
      : currentHousehold();
  if (!hh) return false;
  return writeBlob(workspaceChanceKey(hh.id, planId), {
    ...saved,
    householdMark: run.householdMark ?? hh.mark,
  });
}
