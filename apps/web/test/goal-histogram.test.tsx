import { MonteCarloSettings, type MonteCarloResult } from "@glideworth/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { resultWithGoal, trialOutcome } from "../src/features/chance/failure-timing";
import { FailureHistogram, TrialTable } from "../src/features/chance/chance-charts";

vi.mock("../src/lib/workspace", () => ({ useFormat: () => ({ locale: "en-US", money: String }) }));
vi.mock("../src/components/charts/series-chart", () => ({
  SeriesChart: () => <div>Year chart</div>,
}));
afterEach(cleanup);
const sample: MonteCarloResult = {
  method: "normal",
  trials: 10,
  seed: 1,
  outcomeCounts: {},
  percentiles: [],
  milestoneTiming: [],
  years: [2045, 2046],
  failureYearHistogram: [],
  trialSummaries: [],
  successRate: 1,
  successDefinition: { kind: "never-depleted" },
};

it("does not promise all annual costs were paid for a different goal", () => {
  render(<FailureHistogram mc={sample} />);
  expect(screen.getByText("Every trial met the selected goal.")).toBeTruthy();
});
it("does not label a missing date as a successful trial", () => {
  render(<FailureHistogram mc={{ ...sample, successRate: 0.7 }} />);
  expect(screen.getByText("No failure dates available")).toBeTruthy();
});
it("does not treat earlier depletion as the date of missing the final balance target", () => {
  render(
    <FailureHistogram
      mc={{
        ...sample,
        successRate: 0.7,
        successDefinition: { kind: "end-floor", floor: 50000, metric: "netWorth" },
        failureYearHistogram: [{ year: 2045, count: 3 }],
      }}
    />,
  );
  expect(screen.getByText("Final balance target")).toBeTruthy();
  expect(screen.queryByText("Year chart")).toBeNull();
});

const trial = {
  trial: 0,
  seed: 1,
  startYear: null,
  success: false,
  firstShortfallYear: 2046,
  failureYear: 2045,
  endNetWorthReal: 100,
  outcomeCategoryId: "failed-early",
  milestones: {},
};
it("keeps a restored final goal separate from the depletion index and actual spending gap", () => {
  const settings = MonteCarloSettings.parse({
    success: { kind: "end-floor", metric: "netWorth", floor: 50000 },
  });
  const saved = JSON.parse(
    JSON.stringify({
      result: { ...sample, successDefinition: undefined, trialSummaries: [trial], successRate: 0 },
      settings,
    }),
  );
  const mc = resultWithGoal(saved)!;
  expect(trialOutcome(mc, trial)).toBe("Missed the final balance target");
  render(
    <TrialTable mc={mc} settings={settings} filter={null} selected={null} onSelect={vi.fn()} />,
  );
  expect(screen.getByText("At end")).toBeTruthy();
  expect(screen.getByText("First spending gap")).toBeTruthy();
  expect(screen.getByText("2046")).toBeTruthy();
  expect(screen.queryByText("2045")).toBeNull();
  expect(resultWithGoal({ result: sample, settings })).toBe(sample);
});
it("uses a spending date as a fallback only for annual funding", () => {
  const undated = { ...trial, failureYear: null };
  const mc = {
    ...sample,
    successRate: 0,
    failureYearHistogram: undefined,
    trialSummaries: [undated],
  };
  const { rerender } = render(<FailureHistogram mc={mc} />);
  expect(screen.getByText("No failure dates available")).toBeTruthy();
  rerender(<FailureHistogram mc={{ ...mc, successDefinition: { kind: "all-funded" } }} />);
  expect(screen.getByText("Year chart")).toBeTruthy();
});
