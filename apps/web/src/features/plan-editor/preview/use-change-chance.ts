/**
 * Chance of success before and after the last edit, for the change note. It is the slow number, so it
 * waits until editing pauses, runs in the chance-of-success workers (cancelled by the next edit), and
 * is remembered per projection: the "before" of the next edit is usually this edit's "after".
 */
import { MonteCarloSettings, type ProjectionResult, type SimulationInput } from "@glideworth/core";
import { useEffect, useState } from "react";
import { createChancePool, McCancelled } from "../../chance/mc-pool";
import type { LastChange, Shown } from "./change-note";

/** Quiet time after the last edit before the chance runs start. */
export const CHANCE_SETTLE_MS = 1500;

const rates = new WeakMap<ProjectionResult, number | null>();

/**
 * The plan's own chance settings, with a fixed seed when the plan asks for a fresh one each run, so
 * both sides of the comparison see the same market paths and only the edit moves the number.
 */
export function comparableSettings(input: SimulationInput): MonteCarloSettings {
  const s = MonteCarloSettings.parse(input.plan.monteCarlo ?? {});
  return s.seed === null ? { ...s, seed: 1 } : s;
}

export interface ChangeChance {
  before: number | null | undefined;
  after: number | null | undefined;
  pending: boolean;
}

export function useChangeChance(change: LastChange | null): ChangeChance {
  const [, bump] = useState(0);
  const before = change?.before;
  const after = change?.after;
  const missing = [before, after].filter((s): s is Shown => !!s && !rates.has(s.result));
  const need = missing.length > 0;

  useEffect(() => {
    if (!before || !after || !need) return;
    const abort = new AbortController();
    let pool: ReturnType<typeof createChancePool> | null = null;
    const timer = setTimeout(async () => {
      pool = createChancePool(
        Math.min(4, typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2),
      );
      try {
        for (const s of [after, before]) {
          if (rates.has(s.result)) continue;
          const r = await pool.run(s.input, comparableSettings(s.input), {
            signal: abort.signal,
            metrics: [],
            keepTrials: false,
          });
          rates.set(s.result, r.successRate);
          bump((n) => n + 1);
        }
      } catch (e) {
        if (!(e instanceof McCancelled)) {
          for (const s of [after, before]) if (!rates.has(s.result)) rates.set(s.result, null);
          bump((n) => n + 1);
        }
      } finally {
        pool?.close();
      }
    }, CHANCE_SETTLE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
      pool?.close();
    };
  }, [before, after, need]);

  return {
    before: before ? rates.get(before.result) : undefined,
    after: after ? rates.get(after.result) : undefined,
    pending: !!change && need,
  };
}
