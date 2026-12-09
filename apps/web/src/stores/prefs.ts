/**
 * Preferences that have no home in the `UserSettings` schema yet, kept per browser. Durable,
 * cross-device settings (currency, locale, theme, basis, spending definition...) go through the
 * API; see lib/settings.ts. Everything here is safe to lose: it only changes presentation or the
 * defaults used when something new is created.
 */
import { defaultStockReturn } from "@glideworth/core";
import type { ImportIssue } from "@glideworth/importers";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { demoAwareStorage } from "../lib/demo";

export type DateStyle = "short" | "medium" | "iso";
export type TaxYearConvention = "auto" | "calendar" | "uk-april" | "au-july" | "nz-april";

export interface SuccessBands {
  /** At or above: "on track" (positive tone). */
  good: number;
  /** At or above (and below `good`): "watch" (warning tone). Below: "at risk". */
  fair: number;
}

export interface PlanDefaults {
  retirementAge: number;
  lifeExpectancy: number;
  inflation: number;
  stockReturn: number;
  bondReturn: number;
}

export interface MonteCarloDefaults {
  /** Worker threads; 0 = automatic (cores − 1, at most 6). */
  workers: number;
  trials: number;
  /** null = a new seed each run. */
  seed: number | null;
}

interface PrefsState {
  dateStyle: DateStyle;
  taxYear: TaxYearConvention;
  chartAnimation: boolean;
  smoothCurves: boolean;
  successBands: SuccessBands;
  planDefaults: PlanDefaults;
  monteCarlo: MonteCarloDefaults;
  /** Last seen tour step; null = not started, 'done' = finished or dismissed. */
  tour: string | null;
  /** Post-import "review your imported plans" checklist. */
  importChecklist: ImportChecklist | null;
  /** The issues of the last ProjectionLab import, so the report stays readable afterwards. */
  lastImport: LastImport | null;
  set: (patch: Partial<Omit<PrefsState, "set">>) => void;
}

export interface ImportChecklistItem {
  id: string;
  label: string;
  detail?: string;
  /** Route to open for this item. */
  to: string;
  search?: Record<string, string>;
  /** Plan to activate before navigating. */
  planId?: string;
  done: boolean;
}

export interface LastImport {
  source: string;
  fileName: string;
  at: string;
  issues: ImportIssue[];
  issueCounts: Record<string, number>;
}

export interface ImportChecklist {
  source: string;
  at: string;
  items: ImportChecklistItem[];
}

export const DEFAULT_SUCCESS_BANDS: SuccessBands = { good: 0.8, fair: 0.6 };
const DEFAULT_INFLATION = 0.025;
/**
 * Defaults for new plans made in onboarding. Shares: 6% price growth plus the plan's 1.5% dividends,
 * against 2.5% inflation, is 5% a year above inflation (`defaultStockReturn` in core). Bonds: 1.5%
 * price return plus the plan's 3% bond yield is 2% above inflation, as the schema defaults are.
 */
export const DEFAULT_PLAN_DEFAULTS: PlanDefaults = {
  retirementAge: 0,
  lifeExpectancy: 92,
  inflation: DEFAULT_INFLATION,
  stockReturn: defaultStockReturn(DEFAULT_INFLATION),
  bondReturn: 0.015,
};

/** Plan defaults before version 2 of the stored preferences (about 6% and 4% above inflation). */
const OLD_DEFAULT_STOCK_RETURN = 0.07;
const OLD_DEFAULT_BOND_RETURN = 0.035;

/**
 * Version 1 -> 2: a browser that still holds the old default stock or bond return (most never
 * changed them, but the whole state was saved) moves to the new default. A value someone typed in
 * is kept. Only affects plans created later; existing plans keep their own assumptions.
 */
export function migratePrefs(persisted: unknown, version: number): unknown {
  if (version >= 2 || !persisted || typeof persisted !== "object") return persisted;
  const state = persisted as { planDefaults?: Partial<PlanDefaults> };
  const pd = state.planDefaults;
  if (!pd) return persisted;
  return {
    ...state,
    planDefaults: {
      ...pd,
      ...(pd.stockReturn === OLD_DEFAULT_STOCK_RETURN
        ? { stockReturn: DEFAULT_PLAN_DEFAULTS.stockReturn }
        : {}),
      ...(pd.bondReturn === OLD_DEFAULT_BOND_RETURN
        ? { bondReturn: DEFAULT_PLAN_DEFAULTS.bondReturn }
        : {}),
    },
  };
}
export const DEFAULT_MC: MonteCarloDefaults = { workers: 0, trials: 1000, seed: null };

export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      dateStyle: "medium",
      taxYear: "auto",
      chartAnimation: true,
      smoothCurves: false,
      successBands: DEFAULT_SUCCESS_BANDS,
      planDefaults: DEFAULT_PLAN_DEFAULTS,
      monteCarlo: DEFAULT_MC,
      tour: null,
      importChecklist: null,
      lastImport: null,
      set: (patch) => set(patch),
    }),
    {
      name: "glideworth-prefs",
      version: 2,
      migrate: (persisted, version) => migratePrefs(persisted, version) as PrefsState,
      storage: createJSONStorage(() => demoAwareStorage),
    },
  ),
);

export type SuccessTone = "positive" | "warning" | "negative";

/** The tone for a chance-of-success rate under the user's bands. */
export function successTone(
  rate: number,
  bands: SuccessBands = usePrefs.getState().successBands,
): SuccessTone {
  if (rate >= bands.good) return "positive";
  if (rate >= bands.fair) return "warning";
  return "negative";
}

/** Worker count for Monte Carlo under the user's preference (0 = automatic). */
export function preferredWorkers(auto: number): number {
  const w = usePrefs.getState().monteCarlo.workers;
  return w > 0 ? w : auto;
}
