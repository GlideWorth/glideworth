/**
 * Bug hunt finding 3: after a Current finances edit the chance of success kept showing the old
 * figure as current, because a run was matched on the plan id and version only, and household
 * edits do not change the plan version.
 */
import { buildSimulationInput, type MonteCarloResult } from "@glideworth/core";
import { createSampleDocument, SAMPLE_PLAN_ID } from "@glideworth/core/samples";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inputMark } from "../src/features/chance/chance-memory";
import { chanceFor, useMcStore } from "../src/features/chance/mc-store";
import { checkInChance, planChance, realRunResult } from "../src/features/chance/plan-chance";
import { useAutoChanceOfSuccess, useRememberedChance } from "../src/features/demo/demo-chance";
import { reportChance } from "../src/features/reports/report-view";

vi.mock("../src/features/chance/mc-pool", () => {
  class McCancelled extends Error {}
  return {
    McCancelled,
    runChanceOfSuccess: vi.fn(
      async (_input: unknown, settings: { trials: number; seed: number | null }) =>
        ({ successRate: 0.73, trials: settings.trials, seed: settings.seed }) as MonteCarloResult,
    ),
  };
});

const doc = createSampleDocument();
const plan = doc.plans.find((p) => p.id === SAMPLE_PLAN_ID)!;
const before = buildSimulationInput(doc, plan.id);
// Current finances → a balance edit. The plan (and its version) is untouched.
const edited = {
  ...doc,
  finances: {
    ...doc.finances,
    accounts: doc.finances.accounts.map((a, i) => (i === 0 ? { ...a, balance: 2 } : a)),
  },
};
const after = buildSimulationInput(edited, plan.id);
const oldRun = {
  result: { successRate: 0.88, trials: 1000, seed: 7 } as MonteCarloResult,
  planVersion: plan.version,
  example: false,
  at: 1,
  householdMark: inputMark(before),
};

function Probe({ input }: { input: typeof before }) {
  const run = useRememberedChance(plan, input);
  return <div>{run ? `${run.result.successRate} ${run.stale ? "stale" : "current"}` : "none"}</div>;
}

function Auto({ input }: { input: typeof before }) {
  useAutoChanceOfSuccess(input, plan);
  return null;
}

beforeEach(() => useMcStore.setState({ byPlan: { [plan.id]: oldRun }, demoPhase: {} }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useMcStore.setState({ byPlan: {}, demoPhase: {} });
  sessionStorage.clear();
});

describe("chance of success after a Current finances edit", () => {
  it("is still current for the household it read", () => {
    expect(inputMark(before)).not.toBe(inputMark(after));
    render(<Probe input={before} />);
    expect(screen.getByText("0.88 current")).toBeTruthy();
  });

  it("is marked out of date once the household changed, though the plan version did not", () => {
    render(<Probe input={after} />);
    expect(screen.getByText("0.88 stale")).toBeTruthy();
  });

  it("is re-run in the background with the same trials and seed, then shown as current", async () => {
    vi.stubGlobal("Worker", function Worker() {});
    render(<Auto input={after} />);
    await waitFor(
      () => expect(useMcStore.getState().byPlan[plan.id]!.result.successRate).toBe(0.73),
      { timeout: 3000 },
    );
    const run = useMcStore.getState().byPlan[plan.id]!;
    expect(run.result).toMatchObject({ trials: 1000, seed: 7 });
    expect(chanceFor(run, plan.version, inputMark(after))?.stale).toBe(false);
  });

  it("is not re-run when nothing changed", async () => {
    vi.stubGlobal("Worker", function Worker() {});
    const { runChanceOfSuccess } = await import("../src/features/chance/mc-pool");
    vi.mocked(runChanceOfSuccess).mockClear();
    render(<Auto input={before} />);
    await new Promise((r) => setTimeout(r, 800));
    expect(runChanceOfSuccess).not.toHaveBeenCalled();
  });

  it("a run for another plan version is not shown at all", () => {
    expect(chanceFor(oldRun, plan.version + 1, inputMark(before))).toBeUndefined();
  });
});

describe("the check-in figure and the report", () => {
  it("mark the last check-in's figure out of date when the finances changed since", () => {
    const last = { planVersion: 3, successRate: 0.8 };
    expect(checkInChance(last, 3, false)).toEqual({ rate: 0.8, stale: false });
    expect(checkInChance(last, 3, true)).toEqual({ rate: 0.8, stale: true });
    expect(checkInChance(last, 4, false)).toBeNull();
  });

  it("says so in the report", () => {
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const mc = { successRate: 0.88, trials: 1000, example: false };
    expect(reportChance(mc, null, pct)).toBe("88% · 1000 trials");
    expect(reportChance(mc, null, pct, true)).toMatch(/^88% · 1000 trials · out of date/);
    expect(reportChance(undefined, 0.8, pct, true)).toMatch(/at the last check-in · out of date/);
  });
});

describe("reloading an analysis page without mounting the plan editor", () => {
  function reload() {
    useMcStore
      .getState()
      .put(plan.id, { ...oldRun, householdId: doc.household.id, settings: plan.monteCarlo });
    useMcStore.setState({ byPlan: {} });
  }
  it("restores the run and its settings from this tab", () => {
    reload();
    render(<Probe input={before} />);
    expect(screen.getByText("0.88 current")).toBeTruthy();
    expect(useMcStore.getState().byPlan[plan.id]?.settings).toEqual(plan.monteCarlo);
  });
  it("does not present stale risk as current in the family brief", () => {
    expect(
      realRunResult(planChance(chanceFor(oldRun, plan.version, inputMark(after)), null)),
    ).toBeNull();
  });
  it("marks the latest result temporary and clears an older run if storage fills up", () => {
    reload();
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    try {
      useMcStore.getState().put(plan.id, { ...oldRun, householdId: doc.household.id, at: 2 });
      expect(useMcStore.getState().byPlan[plan.id]?.temporary).toBe(true);
      useMcStore.setState({ byPlan: {} });
      render(<Probe input={before} />);
      expect(screen.getByText("none")).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });
  it("hides a different household's run even in memory", () => {
    useMcStore.getState().put(plan.id, { ...oldRun, householdId: doc.household.id });
    render(<Probe input={{ ...before, household: { ...before.household, id: "other" } }} />);
    expect(screen.getByText("none")).toBeTruthy();
  });
  it("rejects changed finances on reload", () => {
    reload();
    render(<Probe input={after} />);
    expect(screen.getByText("none")).toBeTruthy();
  });
});
